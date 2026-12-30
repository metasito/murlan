"""webm.py in.wav out.webm [kbps]: a loop as WebM Opus that every decoder returns sample for sample as long as it went in.

The encoder is fed the loop's own end before its start and its own start after its end, so neither edge is coded cold;
the container then declares that run-in as Opus pre-skip and the rest as discard padding. The timestamps are written on a
0.5 ms scale, because pre-skip's 6.5 ms does not fit ffmpeg's 1 ms one (docs/engineering/MUSIC.md)."""

import subprocess, sys, struct, tempfile, os
import numpy as np

SR = 48000
RUN = 4800
PRE = 312


def vint(n, size=None):
    size = size or next(k for k in range(1, 9) if n < (1 << 7 * k) - 1)
    return ((1 << 7 * size) | n).to_bytes(size, "big")


def el(i, d):
    return bytes.fromhex(i) + vint(len(d)) + d


def u(n):
    return n.to_bytes(max(1, (n.bit_length() + 7) // 8), "big")


def packets(ogg):
    b = open(ogg, "rb").read()
    i = 0
    out = []
    cur = b""
    while i < len(b):
        assert b[i : i + 4] == b"OggS"
        n = b[i + 26]
        seg = b[i + 27 : i + 27 + n]
        p = i + 27 + n
        for s in seg:
            cur += b[p : p + s]
            p += s
            if s < 255:
                out.append(cur)
                cur = b""
        i = p
    return out[0], out[2:]


def make(wav, dst, kbps=96):
    raw = subprocess.run(["ffmpeg", "-v", "error", "-i", wav, "-f", "f32le", "-ac", "2", "-ar", str(SR), "-"], capture_output=True, check=True).stdout
    x = np.frombuffer(raw, np.float32).reshape(-1, 2)
    N = len(x)
    y = np.concatenate([x[-RUN:], x, x[:RUN]]).astype(np.float32)
    with tempfile.TemporaryDirectory() as d:
        subprocess.run(
            [
                "ffmpeg",
                "-v",
                "error",
                "-f",
                "f32le",
                "-ar",
                str(SR),
                "-ac",
                "2",
                "-i",
                "-",
                "-c:a",
                "libopus",
                "-b:a",
                f"{kbps}k",
                "-frame_duration",
                "20",
                d + "/a.opus",
            ],
            input=y.tobytes(),
            check=True,
        )
        head, pk = packets(d + "/a.opus")
    pre = struct.unpack("<H", head[10:12])[0]
    assert pre == PRE, pre
    skip = pre + RUN
    k = -(-(skip + N) // 960)
    pk = pk[:k]
    assert len(pk) == k
    drop = k * 960 - skip - N
    head = head[:10] + struct.pack("<H", skip) + head[12:]
    ns = lambda s: s * 1_000_000_000 // SR
    audio = el("B5", struct.pack(">d", float(SR))) + el("9F", u(2)) + el("6264", u(32))
    track = (
        el("D7", u(1))
        + el("73C5", u(1))
        + el("9C", u(0))
        + el("83", u(2))
        + el("86", b"A_OPUS")
        + el("56AA", u(ns(skip)))
        + el("56BB", u(80_000_000))
        + el("E1", audio)
        + el("63A2", head)
    )
    info = el("2AD7B1", u(500_000)) + el("4489", struct.pack(">d", N / 24)) + el("4D80", b"murlan") + el("5741", b"murlan")
    body = el("1549A966", info) + el("1654AE6B", el("AE", track))
    for c in range(0, k, 100):
        cl = el("E7", u(c * 40))
        for j in range(c, min(c + 100, k)):
            b = vint(1) + struct.pack(">h", (j - c) * 40)
            if j == k - 1 and drop:
                cl += el("A0", el("A1", b + b"\0" + pk[j]) + el("75A2", ns(drop).to_bytes(8, "big", signed=True)))
            else:
                cl += el("A3", b + b"\x80" + pk[j])
        body += el("1F43B675", cl)
    ebml = el("4286", u(1)) + el("42F7", u(1)) + el("42F2", u(4)) + el("42F3", u(8)) + el("4282", b"webm") + el("4287", u(4)) + el("4285", u(2))
    open(dst, "wb").write(el("1A45DFA3", ebml) + bytes.fromhex("18538067") + vint(len(body), 8) + body)
    return N, os.path.getsize(dst)


if __name__ == "__main__":
    print(make(sys.argv[1], sys.argv[2], int(sys.argv[3]) if len(sys.argv) > 3 else 96))
