"""The two loops: one tune of our own, full for the menus and thinned out for the table. 72 to the minute, eight bars, F major.

    SOUND_SOURCES=<folder> python3 scripts/sounds/music.py

Every note is laid on a ring as long as the loop, reverb and filters with it, so the end already rings into the beginning.
"""

import glob
import subprocess
import tempfile

import numpy as np
import soundfile as sf
from scipy import signal
from scipy.ndimage import maximum_filter1d, uniform_filter1d

import sources
import webm
from dsp import bell, lufs, pass_filter, shelf
from sources import DRUMS, ROOT, SR, STRUCK, load, midi

LENGTH = 1_280_000
BEAT = 40_000
CEILING = 10 ** (-1.6 / 20)
OUT = ROOT / "assets/music"
KBPS = dict(menu=88, hand=80)
# What a small speaker plays starts at some 450 Hz: the lift over 500 Hz is what makes the table's loop heard on a phone.
LIFT_DB = dict(menu=3.2, hand=6.0)
LUFS = dict(menu=-17.2, hand=-17.3)
# Where in the ring the file starts: moved until the encoded join is well under tests/e2e/musicLoops.spec.ts's limit.
START = dict(menu=48, hand=0)

rng = np.random.default_rng(7)


class Ring:
    def __init__(self):
        self.buses = {}

    def add(self, bus, x, beat, gain=1.0, pan=0.0):
        b = self.buses.setdefault(bus, np.zeros((LENGTH, 2)))
        i = int(round(beat * BEAT)) % LENGTH
        a = (pan + 1) * np.pi / 4
        x = x * gain * np.array([np.cos(a), np.sin(a)]) * 2**0.5
        while len(x):
            k = min(len(x), LENGTH - i)
            b[i : i + k] += x[:k]
            x, i = x[k:], 0


def around(x, sos):
    """Run over the ring twice and kept the second time, so the filter's state at the join is the steady one."""
    return signal.sosfilt(sos, np.concatenate([x, x]), axis=0)[LENGTH:]


def reverb(x, impulse):
    h = np.zeros((LENGTH, 2))
    h[: len(impulse)] = impulse
    return np.fft.irfft(np.fft.rfft(x, axis=0) * np.fft.rfft(h, axis=0), LENGTH, axis=0)


def room(rt, seed, low=250, high=4500, pre=0.012):
    r = np.random.default_rng(seed)
    n = int(rt * 1.2 * SR)
    t = np.arange(n) / SR
    h = r.standard_normal((n, 2)) * 10 ** (-3 * t / rt)[:, None]
    dark = signal.sosfilt(pass_filter("lp", 1400, 1), h, axis=0)
    m = np.clip(t / (rt * 0.5), 0, 1)[:, None]
    h = signal.sosfilt(pass_filter("bp", [low, high], 1), h * (1 - m) + dark * m * 1.4, axis=0)
    h[: int(0.02 * SR)] *= np.linspace(0, 1, int(0.02 * SR))[:, None]
    h /= np.sqrt((h**2).sum(0))
    out = np.zeros((n + int(pre * SR), 2))
    out[int(pre * SR) :] = h
    for ms, g, side in [(11, 0.35, 0), (17, 0.3, 1), (23, 0.24, 0), (31, 0.2, 1), (41, 0.15, 0), (47, 0.13, 1)]:
        out[int(ms * SR / 1000), side] += g * 0.5
    return out


def limit(x):
    """Follows the worst true peak 10 ms either way round the ring."""
    up = np.abs(signal.resample_poly(np.concatenate([x[-480:], x, x[:480]]), 4, 1, axis=0)).max(1)
    peak = up.reshape(-1, 4).max(1)[480:-480]
    gain = np.minimum(1, CEILING / np.maximum(maximum_filter1d(peak, 963, mode="wrap"), 1e-9))
    return x * uniform_filter1d(gain, 961, mode="wrap")[:, None]


def master(x, target):
    x = around(x - x.mean(0), pass_filter("hp", 38))
    for _ in range(3):
        x = limit(x * 10 ** ((target - lufs(np.concatenate([x, x]), SR)) / 20))
    return x


def before_the_beat(x, ms=14):
    """Starts the file a few ms ahead of the first beat, where the ring is quietest."""
    k = int(ms * SR / 1000)
    e = np.convolve((x**2).sum(1), np.ones(96) / 96, "same")
    return np.roll(x, k * 2 - int(np.argmin(np.roll(e, k * 2)[: k * 2])), axis=0)


def struck(pattern):
    out = []
    for path in sorted(glob.glob(pattern)):
        x = load(path, SR, 2)
        peak = np.abs(x).max()
        out.append(x[max(0, int(np.argmax(np.abs(x).max(1) > peak * 0.03)) - 24) :] / peak)
    return out


CHORDS = [
    ("F1", ["A3", "C4", "E4", "G4"]),
    ("D1", ["F3", "A3", "C4", "E4"]),
    ("A#1", ["A3", "C4", "D4", "F4"]),
    ("C1", ["A#3", "D4", "F4", "G4"]),
    ("A1", ["A3", "C4", "E4", "G4"]),
    ("D1", ["F3", "A3", "C4", "E4"]),
    ("G1", ["A#3", "D4", "F4", "A4"]),
    ("C1", ["A#3", "D4", "F4", "A4"]),
]
# bar, beat, note, beats
THEME = [
    (0, 1, "C5", 0.5), (0, 1.5, "F5", 0.5), (0, 2, "A5", 1.5), (0, 3.5, "G5", 0.5), (1, 0, "F5", 1.5), (1, 1.5, "D5", 0.5), (1, 2, "C5", 2),
    (2, 1, "D5", 0.5), (2, 1.5, "F5", 0.5), (2, 2, "A5", 1.5), (2, 3.5, "F5", 0.5), (3, 0, "G5", 3),
    (4, 1, "C5", 0.5), (4, 1.5, "F5", 0.5), (4, 2, "A5", 1), (4, 3, "C6", 1), (5, 0, "A5", 1.5), (5, 1.5, "G5", 0.5), (5, 2, "F5", 2),
    (6, 1, "D5", 0.5), (6, 1.5, "F5", 0.5), (6, 2, "G5", 1), (6, 3, "A5", 0.5), (6, 3.5, "F5", 0.5), (7, 0, "G5", 3),
]  # fmt: skip
TABLE_THEME = [n for n in THEME if n[0] in (0, 4) and n[1] >= 1] + [(7, 0, "G5", 3)]
LEAN = 0.10


def played(beat):
    """The second eighth leans back a little, and nothing falls exactly on its beat."""
    f = beat % 1
    lean = LEAN if abs(f - 0.5) < 0.01 else LEAN * 0.55 if abs(f - 0.25) < 0.01 or abs(f - 0.75) < 0.01 else 0
    return beat + lean + rng.normal(0, 0.006)


def compose(table, mar, vib, bas, shaker, cajon, kick):
    r = Ring()
    for b, (root, chord) in enumerate(CHORDS):
        at = b * 4
        for k, n in enumerate(chord):
            side = -0.45 + 0.3 * k
            r.add(
                "vib",
                vib.note(midi(n), 0.55 + rng.uniform(-0.05, 0.05), sec=4.6 if table else 3.4, release=0.6),
                at + k * 0.03 + rng.normal(0, 0.004),
                0.42,
                side,
            )
            if table and k >= 1:
                r.add("high", vib.note(midi(n) + 12, 0.42, sec=3.6, release=0.8), at + k * 0.03 + 0.02, 0.34, -side)
            if not table and b % 2 == 1:
                r.add("vib", vib.note(midi(n), 0.34, sec=1.6, release=0.5), played(at + 2.5) + k * 0.02, 0.36, side)
        low = midi(root) + 12
        r.add("bass", bas.note(low, 0.9, sec=2.4, release=0.25), at + rng.normal(0, 0.004), 0.68)
        if not table:
            r.add("bass", bas.note(low + (7 if low + 7 < 48 else -5), 0.6, sec=0.8, release=0.15), played(at + 2.5), 0.5)
            r.add("bass", bas.note(low, 0.5, sec=0.5, release=0.12), played(at + 3.5), 0.36)
        elif b % 2 == 0:
            r.add("bass", bas.note(low, 0.5, sec=1.2, release=0.2), played(at + 2.5), 0.4)
        figure = [0, 2, 1, 3, 2, 1, 3, 2] if b % 2 == 0 else [3, 1, 2, 0, 1, 2, 1, 3]
        for i in range(8):
            if table and i in ((1, 3, 6) if b % 2 else (0, 3, 5, 7)):
                continue
            g = (0.62 if i % 2 == 0 else 0.42) * (0.8 if table else 1) * rng.uniform(0.88, 1.1)
            when, side = played(at + i * 0.5), 0.35 if i % 2 else 0.1
            r.add("mar", mar.note(midi(chord[figure[i]]), g, layer=0, sec=1.2, release=0.3), when, g, side)
            if table:
                r.add("high", mar.note(midi(chord[figure[i]]) + 12, g, layer=0, sec=0.9, release=0.3), when, g * 0.8, side)
        for i in range(0, 16, 2 if table else 1):
            g = [0.55, 0.18, 0.34, 0.2][i % 4] * rng.uniform(0.8, 1.15) * (0.7 if table else 1)
            r.add("shaker", shaker[int(rng.integers(len(shaker)))][:9000], played(at + i * 0.25), g * 0.95, -0.3)
        if not table:
            r.add("kit", kick[b % len(kick)], at, 0.6)
            r.add("kit", kick[(b + 1) % len(kick)], played(at + 2.5), 0.4)
            for beat in (1, 3):
                r.add("kit", cajon[int(rng.integers(len(cajon)))], at + beat + rng.normal(0.01, 0.004), 0.34, 0.15)
    for b, t, n, beats in TABLE_THEME if table else THEME:
        g = (0.85 if beats >= 1 else 0.62) * (0.62 if table else 1) * rng.uniform(0.94, 1.05)
        when = played(b * 4 + t)
        if table:
            r.add("lead", vib.note(midi(n) - 12, g, sec=beats * 0.9 + 1.2, release=0.7), when, g * 0.55, 0.05)
            r.add("lead", vib.note(midi(n), g, sec=beats * 0.9 + 1.2, release=0.7), when, g * 0.6, 0.05)
        else:
            r.add("lead", mar.note(midi(n), g, layer=1, sec=2, release=0.3), when, g * 0.72, 0.05)
            r.add("lead", vib.note(midi(n) - 12, g, sec=beats * 0.85 + 0.5, release=0.5), when + 0.012, g * 0.5, -0.1)
    b = r.buses
    b["vib"] = around(around(b["vib"], shelf(3500, -5)), bell(220, -3, 0.7))
    b["bass"] = around(around(b["bass"], shelf(2500, -6)), bell(900, 2.5, 0.7)) * (0.8 if table else 1)
    b["shaker"] = around(around(b["shaker"], pass_filter("hp", 2500)), shelf(6000, -5))
    if table:
        b["high"] = around(b["high"], shelf(4000, -4)) * 1.3
    else:
        b["kit"] = around(b["kit"], shelf(3000, -6))
    send = dict(vib=0.30, high=0.34, mar=0.26, lead=0.34, shaker=0.2, kit=0.12, bass=0.05)
    return sum(b.values()) + reverb(sum(b[k] * v for k, v in send.items() if k in b), room(1.15, seed=5)) * 0.55


def main():
    parts = (
        sources.marimba(),
        sources.vibraphone(),
        sources.contrabass(),
        struck(STRUCK + "Shaker, Small/Mid_ShakerDouble_*"),
        struck(STRUCK + "Cajon/Cajon_hit2_pp*") + struck(STRUCK + "Cajon/Cajon_hit3_p_*"),
        struck(DRUMS + "Bass Drum 2/bassdrum_hit_pp*"),
    )
    for name in ("menu", "hand"):
        x = around(compose(name == "hand", *parts), pass_filter("lp", 9500))
        x = around(before_the_beat(x), shelf(500, LIFT_DB[name]))
        x = before_the_beat(master(around(x, pass_filter("lp", 6800)), LUFS[name]))
        with tempfile.NamedTemporaryFile(suffix=".wav") as wav:
            sf.write(wav.name, np.roll(x, -START[name], axis=0), SR, subtype="FLOAT")
            webm.make(wav.name, OUT / f"{name}.webm", KBPS[name])
            flac = ["-map_metadata", "-1", "-c:a", "flac", "-compression_level", "12", "-sample_fmt", "s16"]
            subprocess.run(["ffmpeg", "-y", "-v", "error", "-i", wav.name, *flac, OUT / f"native/{name}.flac"], check=True)


if __name__ == "__main__":
    main()
