"""The music of the game: one seven-note motif, "the bow", D D A B C E D - a proud fifth up, a sly raised sixth, an unexpected sixth down and a bow.

SOUND_SOURCES=<folder> python3 scripts/sounds/music.py [menu hand win]
"""

import glob, subprocess, sys, tempfile
import numpy as np
import soundfile as sf
from scipy import signal
import effects, webm
from band import R, Drums, comp, eq, insts, pan, rd, room
from dsp import lufs
from sources import ROOT, SR

OUT = ROOT / "assets/music"
KBPS = dict(menu=80, hand=64)
# Where in the ring the file starts: moved until the encoded join is well under tests/e2e/musicLoops.spec.ts's limit.
START = dict(menu=-480, hand=0)
IN = insts()
KIT = Drums()
PAN = dict(
    bass=0, cello=0.15, tuba=0.22, lute=0.3, harps=0.3, vio=-0.3, via=0.12, vcs=0.28, clS=-0.15, cl=-0.12, bsn=0.2, trH=0.25, trS=0.1, hn=-0.2, rh=0
)
SEND = dict(
    bass=0.05, cello=0.16, tuba=0.18, lute=0.16, harps=0.18, vio=0.2, via=0.2, vcs=0.18, clS=0.2, cl=0.24, bsn=0.2, trH=0.28, trS=0.28, hn=0.3, rh=0.1
)
LATE = dict(bass=0.004, rh=0.006, lute=0.002, vio=0.006, via=0.004, vcs=0.003, cl=-0.03, trH=-0.035, cello=0.0, tuba=-0.008, hn=-0.02, trS=-0.012)


class Song:
    def __init__(s, bpm, bars, swing=0.6, seed=1, loop=True, tail=0.0):
        s.b = 60 / bpm
        s.n = int(round(bars * 4 * s.b * SR))
        s.loop = loop
        s.N = s.n if loop else s.n + int(tail * SR)
        s.sw = swing
        s.r = np.random.default_rng(seed)
        s.st = {}
        s.drift = np.cumsum(s.r.normal(0, 0.0012, bars * 8 + 64))
        s.drift -= np.linspace(s.drift[0], s.drift[-1], len(s.drift))

    def t(s, bar, beat):
        """seconds of a place; eighths lean, a slow drift of a few ms like players breathing together"""
        x = (bar - 1) * 4 + beat - 1
        w = np.floor(x)
        f = x - w
        f = f / 0.5 * s.sw if f <= 0.5 else s.sw + (f - 0.5) / 0.5 * (1 - s.sw)
        return (w + f) * s.b + s.drift[int(max(0, w * 2)) % len(s.drift)] * 0.9

    def put(s, k, x, at):
        B = s.st.setdefault(k, np.zeros((s.N, 2), np.float64))
        i = int(round(at * SR))
        if s.loop:
            i %= s.N
            while len(x):
                m = min(len(x), s.N - i)
                B[i : i + m] += x[:m]
                x = x[m:]
                i = 0
        else:
            i = max(0, i)
            m = min(len(x), s.N - i)
            if m > 0:
                B[i : i + m] += x[:m]

    def play(s, k, bar, beat, m, ln=0.5, vel=0.6, stem=None, rel=0.1, jit=0.006):
        v = float(np.clip(vel + s.r.normal(0, 0.05), 0.05, 1))
        at = s.t(bar, beat) + LATE.get(k, 0) + s.r.normal(0, jit * 0.6)
        end = s.t(bar, beat + ln) if (beat + ln) < 9 else s.t(bar, beat) + ln * s.b
        y = IN[k].note(m, v, max(0.05, end - s.t(bar, beat)), rel)
        s.put(stem or k, pan(y, PAN[k]) if k not in ("rh",) else y, at)

    def drum(s, kind, bar, beat, vel, stem="kit", late=0.0):
        y = KIT.hit(kind, vel, s.r) if "/" in kind else KIT.perc(kind, vel, s.r)
        s.put(stem, y, s.t(bar, beat) + late + s.r.normal(0, 0.0028))

    def timp(s, bar, beat, m, vel):
        F = [("3", 37.33), ("2", 34.2), ("4", 40.1), ("5", 42.4), ("1", 46.7)]
        n, p = min(F, key=lambda a: abs(a[1] - m))
        v = 2 if vel < 0.45 else 3 if vel < 0.8 else 4
        G = sorted(glob.glob(R + "VCSL/" + f"Membranophones/Struck Membranophones/Timpani 1/Hit/Timpani{n}_Hit_v{v}_rr*"))
        x = rd(G[s.r.integers(len(G))])
        r = 2 ** ((m - p) / 12)
        i = np.arange(int(len(x) / r) - 2) * r
        y = np.stack([np.interp(i, np.arange(len(x)), x[:, c]) for c in (0, 1)], 1)
        s.put("timp", y * vel, s.t(bar, beat))

    def mix(s, lv, bus=(-19, 1.8), out=-18.0, rsec=0.6):
        """every stem is set by its measured loudness, then one room and one bus for all"""
        h = room(rsec)
        L = np.zeros((s.N, 2))
        W = np.zeros((s.N, 2))
        s.parts = {}
        for k, x in s.st.items():
            if k not in lv:
                raise KeyError(k)
            y = TONE.get(k, lambda z: z)(np.concatenate([x[-SR:], x]) if s.loop else x)
            y = y[SR:] if s.loop else y
            act = np.abs(y).max(1) > 1e-4
            l = lufs(y[act], SR) if act.sum() > SR else -40
            y = y * 10 ** ((lv[k] - l) / 20)
            s.parts[k] = y
            L += y
            W += y * SEND.get(k, 0.12 if k != "kit" else 0.07)
        if s.loop:
            w = np.stack([np.fft.irfft(np.fft.rfft(W[:, c]) * np.fft.rfft(h[:, c], s.N), s.N) for c in (0, 1)], 1)
        else:
            w = np.stack([signal.fftconvolve(W[:, c], h[:, c])[: s.N] for c in (0, 1)], 1)
        w = eq(w, "hp", 180)
        x = L + w * 1.0
        g = 10 ** ((-18 - lufs(x, SR)) / 20)
        x = x * g
        E = lambda z: eq(eq(eq(z, "hp", 34), "pk", 300, -1.2, 0.8), "hs", 7000, 1.2)
        x = E(np.concatenate([x[-SR:], x]))[SR:] if s.loop else E(x)
        x = comp(x, bus[0], bus[1], wrap=s.loop)
        x = np.tanh(x * 1.05) / 1.05
        return x * 10 ** ((out - lufs(x, SR)) / 20)


TONE = dict(
    bass=lambda x: eq(eq(x, "pk", 900, 3, 0.7), "pk", 90, -1.5, 0.9),
    kit=lambda x: eq(eq(x, "hs", 9000, -2), "pk", 400, -1.5),
    lead=lambda x: eq(eq(x, "hp", 170), "pk", 2600, 1.5, 0.8),
    comp=lambda x: eq(x, "hp", 190),
    lute=lambda x: eq(x, "hp", 220),
    harps=lambda x: eq(eq(x, "hp", 300), "hs", 5500, -5),
    rh=lambda x: eq(eq(x, "hp", 130), "hs", 3500, -2),
    tuba=lambda x: eq(x, "pk", 500, 2, 0.8),
    ans=lambda x: eq(eq(x, "hp", 220), "hs", 5000, -4),
    wind=lambda x: eq(eq(x, "hp", 200), "hs", 5000, -2),
    timp=lambda x: eq(x, "pk", 110, -2),
)
# --- the notes ---
D2, F2, G2, A2, B1 = 38, 41, 43, 45, 35
CH = {
    "Dm9": (38, [53, 57, 60, 64]),
    "G13": (43, [53, 57, 59, 64]),
    "F9": (41, [52, 55, 57, 60]),
    "A7": (45, [49, 55, 58, 61]),
    "A7b": (33, [49, 53, 55, 61]),
    "Bb": (34, [53, 57, 62, 65]),
    "Gm9": (43, [53, 57, 58, 62]),
    "Em7b5": (40, [50, 55, 58, 62]),
    "C13": (36, [52, 57, 58, 62]),
    "F6": (41, [50, 53, 57, 60]),
    "C9": (36, [52, 55, 58, 62]),
    "Am7": (33, [52, 55, 60, 64]),
    "Dm7": (38, [53, 57, 60, 65]),
    "Eb": (39, [50, 55, 58, 65]),
    "A7s": (33, [50, 55, 57, 64]),
}
A_CH = [["Dm9"], ["Dm9", "G13"], ["F9"], ["A7b"], ["Bb"], ["Gm9"], ["Em7b5", "A7b"], ["Dm9"]]
A2_CH = A_CH[:6] + [["C13"], ["F6"]]
B_CH = [["Bb"], ["C9"], ["Am7"], ["Dm7"], ["Gm9"], ["C9"], ["Eb"], ["A7s", "A7b"]]
TUNE_A = [
    (0, 4, 62, 0.5),
    (0, 4.5, 62, 0.5),
    (1, 1, 69, 1.3),
    (1, 2.5, 71, 0.45),
    (1, 3, 72, 0.9),
    (1, 4.5, 64, 0.45),
    (2, 1, 62, 0.7),
    (2, 4, 65, 0.5),
    (2, 4.5, 65, 0.5),
    (3, 1, 72, 1.3),
    (3, 2.5, 74, 0.45),
    (3, 3, 76, 0.9),
    (3, 4.5, 67, 0.45),
    (4, 1, 65, 0.5),
    (4, 2, 64, 0.7),
    (4, 4, 69, 0.5),
    (4, 4.5, 70, 0.5),
    (5, 1, 74, 1.3),
    (5, 2.5, 72, 0.45),
    (5, 3, 70, 0.9),
    (5, 4.5, 62, 0.45),
    (6, 1, 67, 0.9),
    (6, 2.5, 70, 0.45),
    (6, 3, 69, 0.45),
    (6, 3.5, 67, 0.45),
    (6, 4.5, 65, 0.45),
]
END_D = [
    (7, 1, 64, 0.9),
    (7, 2, 67, 0.45),
    (7, 2.5, 70, 0.45),
    (7, 3, 73, 0.9),
    (7, 4.5, 76, 0.45),
    (8, 1, 74, 0.6),
    (8, 2.5, 69, 0.45),
    (8, 3, 62, 0.9),
]
END_F = [
    (7, 1, 64, 0.9),
    (7, 2, 67, 0.45),
    (7, 2.5, 70, 0.45),
    (7, 3, 74, 0.9),
    (7, 4.5, 72, 0.45),
    (8, 1, 69, 0.6),
    (8, 2.5, 64, 0.45),
    (8, 3, 65, 0.9),
]
TUNE_B = [
    (1, 1, 74, 1.9),
    (1, 3, 72, 0.5),
    (1, 3.5, 74, 0.5),
    (1, 4, 77, 1),
    (2, 1, 76, 1.4),
    (2, 2.5, 72, 1.2),
    (3, 1, 72, 1.9),
    (3, 3, 71, 0.5),
    (3, 3.5, 72, 0.5),
    (3, 4, 76, 1),
    (4, 1, 74, 1.4),
    (4, 2.5, 69, 1.2),
    (5, 1, 70, 1.9),
    (5, 3, 69, 0.5),
    (5, 3.5, 70, 0.5),
    (5, 4, 74, 1),
    (6, 1, 72, 1.4),
    (6, 2.5, 67, 1.2),
    (7, 1, 67, 1.9),
    (7, 3, 70, 0.5),
    (7, 3.5, 74, 0.5),
    (7, 4, 77, 1),
    (8, 1, 76, 1.3),
    (8, 2.5, 73, 0.5),
    (8, 3, 69, 0.8),
]


def bassline(s, b0, CH_, vel=0.62, busy=1.0, stem="bass"):
    for i, c in enumerate(CH_):
        b = b0 + i
        r = CH[c[0]][0]
        nx = CH[(CH_[(i + 1) % len(CH_)])[0]][0]
        lo = lambda m: m - 12 if m > 43 else m + 12 if m < 30 else m
        r = lo(r)
        P = lambda bt, m, l, v: s.play("bass", b, bt, m, l, v, stem, rel=0.09)
        P(1, r, 1.2, vel + 0.14)
        u = r + 12 if r < 36 else r + 7
        if len(c) > 1:
            q = lo(CH[c[1]][0])
            P(2.5, u, 0.4, vel - 0.1)
            P(3, q, 0.9, vel + 0.05)
            P(4.5, nx - 1 if nx - 1 > 28 else nx + 2, 0.4, vel - 0.05)
        elif i % 2 == 0:
            P(2.5, r + 7, 0.42, vel - 0.08)
            P(3.5, u, 0.42, vel)
            P(4.5, r + 7 if s.r.random() < 0.5 else (nx + (1 if nx < r else -1)), 0.4, vel - 0.12)
        else:
            P(2.5, r, 0.4, vel - 0.12)
            P(3, r + 7, 0.8, vel)
            if s.r.random() < 0.8 * busy:
                P(4, r + (3 if c[0] in ("Dm9", "Gm9", "Dm7", "Am7") else 4), 0.45, vel - 0.1)
            P(4.5, nx + (2 if s.r.random() < 0.4 else -1), 0.4, vel - 0.06)


def groove(s, b0, n, kind, fill=()):
    r = s.r
    for i in range(n):
        b = b0 + i
        f = b in fill
        if kind == "table":
            s.drum("kick/snoff", b, 1, 0.36)
            s.drum("kick/snoff", b, 3.5 if i % 2 else 2.5, 0.24)
            for x in (2, 4):
                s.drum("snareoff/crossstick", b, x, 0.36, late=0.006)
            for x in (1, 1.5, 2, 2.5, 3, 3.5, 4, 4.5):
                if (x * 2) % 2 == 0 or r.random() < 0.72:
                    s.drum("hh/closed", b, x, (0.3 if x in (2, 4) else 0.2 if x in (1, 3) else 0.13) + r.normal(0, 0.02))
            if i % 4 == 3:
                s.drum("hh/pedal", b, 4.5, 0.3)
        else:
            full = kind == "full"
            s.drum("kick/snoff", b, 1, 0.55)
            s.drum("kick/snoff", b, 2.5, 0.36)
            s.drum("kick/snoff", b, 3, 0.4) if i % 2 == 0 else s.drum("kick/snoff", b, 3.5, 0.42)
            for x in (2, 4):
                s.drum("snare/center" if full else "snareoff/crossstick", b, x, 0.42 if full else 0.5, late=0.007)
            for x in (1, 1.5, 2, 2.5, 3, 3.5, 4, 4.5):
                s.drum(
                    "hh/closed" if not (x == 4.5 and i % 4 == 3) else "hh/half",
                    b,
                    x,
                    (0.4 if x in (2, 4) else 0.3 if x in (1, 3) else 0.2) + r.normal(0, 0.03),
                )
            for x, p in ((1.75, 0.35), (2.75, 0.5), (3.25, 0.3), (4.75, 0.2)):
                if r.random() < p and not f:
                    s.drum("snare/offcenter" if full else "snareoff/offcenter", b, x, 0.06 + r.uniform(0, 0.05))
            s.drum("shaker", b, 1.5, 0.3) if full else None
            for x in (2.5, 3.5, 4.5):
                s.drum("shaker", b, x, 0.3) if full else None
        if f:  # the drummer's wink: a short field-drum figure
            for x, v in ((3, 0.3), (3.25, 0.16), (3.5, 0.34), (3.75, 0.18), (4, 0.4), (4.25, 0.2), (4.5, 0.46), (4.75, 0.24)):
                s.drum("snare/center" if x % 1 in (0, 0.5) else "snare/offcenter", b, x, v * (0.9 if kind != "table" else 0.55))


def comping(s, b0, CH_, vel=0.4, mode="pizz"):
    for i, c in enumerate(CH_):
        b = b0 + i
        for h, cc in enumerate(c):
            V = CH[cc][1]
            beats = ((2.5, 0.4), (4, 0.4)) if len(c) == 1 else (((2.5, 0.4),) if h == 0 else ((4, 0.4),))
            for bt, l in beats:
                if mode != "thin" or (i % 2 == 0 and bt == 2.5) or (i % 4 == 3 and bt == 4):
                    for m, k in zip(V, ("vcs", "via", "via", "vio")):
                        s.play(k, b, bt, m if m >= 55 or k != "vio" else m + 12, l + 0.8, vel + s.r.normal(0, 0.04), "comp", rel=0.25, jit=0.009)


def keys(s, b0, CH_, vel=0.3):
    for i, c in enumerate(CH_):
        for h, cc in enumerate(c):
            L = 3.7 if len(c) == 1 else 1.8
            for j, m in enumerate(CH[cc][1]):
                s.play("rh", b0 + i, 1 + 2 * h + j * 0.02, m, L, vel, "rh", rel=0.35)


def lead(s, b0, T, vel=0.6, lay=("pizz", "lute"), up=12):
    for j, (b, bt, m, l) in enumerate(T):
        ac = vel + (0.14 if bt == 1 else 0.02 if bt in (3,) else -0.06)
        if "pizz" in lay:
            s.play("vio", b0 + b - 1, bt, m + up, l + 0.7, ac, "lead", rel=0.3)
            s.play("via", b0 + b - 1, bt, m, l + 0.7, ac - 0.03, "lead", rel=0.3)
        if "lute" in lay:
            s.play("lute", b0 + b - 1, bt, m, l + 0.5, ac, "lute", rel=0.2)
        if "cello" in lay:
            s.play("cello", b0 + b - 1, bt, m - 12, l + 0.6, ac, "lead", rel=0.3)
        if "clS" in lay:
            s.play("clS", b0 + b - 1, bt, m, min(l, 0.8), ac - 0.1, "wind", rel=0.08)
        if "cl" in lay:
            s.play("cl", b0 + b - 1, bt, m, l * 0.97, ac - 0.12, "wind", rel=0.09)
        if "harps" in lay:
            s.play("harps", b0 + b - 1, bt, m + up, l + 0.2, 0.5, "harps", rel=0.12)


def bow(s, b, vel=0.55, notes=((2.5, 38), (3, 41), (3.5, 38)), bsn=True):
    """the low voices bow back"""
    for x, m in notes:
        s.play("tuba", b, x, m, 0.42, vel, "tuba", rel=0.08)
        if bsn:
            s.play("bsn", b, x, m + 12, 0.4, vel - 0.1, "ans", rel=0.08)


def trumpet(s, b, T, vel=0.5):
    for bt, m, l in T:
        s.play("trH", b, bt, m, l, vel, "ans", rel=0.1)


def ride(s, b0, n, fill=(), v=0.5):
    """half-time feel: kick, one soft backbeat on three, the ride carries the swing"""
    r = s.r
    for i in range(n):
        b = b0 + i
        s.drum("kick/snoff", b, 1, v + 0.08)
        s.drum("kick/snoff", b, 2.5, v - 0.14)
        if i % 2:
            s.drum("kick/snoff", b, 4.5, v - 0.2)
        s.drum("snare/center", b, 3, v - 0.06, late=0.012)
        s.drum("hh/pedal", b, 2, 0.22)
        s.drum("hh/pedal", b, 4, 0.22)
        for x in (1, 2, 2.5, 3, 4, 4.5):
            s.drum("flatride/ride", b, x, (0.32 if x in (1, 3) else 0.36 if x in (2, 4) else 0.2) + r.normal(0, 0.025))
        if b in fill:
            for x, k in ((4, 0.32), (4.25, 0.16), (4.5, 0.38), (4.75, 0.22)):
                s.drum("snare/center" if x % 0.5 == 0 else "snare/offcenter", b, x, k)
        elif r.random() < 0.5:
            s.drum("snare/offcenter", b, (1.75, 3.75)[r.integers(2)], 0.07)


def menu(bpm=96, seed=3):
    s = Song(bpm, 32, seed=seed)
    full = A_CH + A2_CH + B_CH + A_CH
    bassline(s, 1, full)
    groove(s, 1, 8, "soft", (8,))
    groove(s, 9, 8, "soft", (16,))
    ride(s, 17, 8, (24,), 0.44)
    groove(s, 25, 8, "soft", (32,))
    for b in list(range(9, 17)) + list(range(25, 33)):  # the kit opens up in the second and the last eight, without more hats
        for x in (2, 4):
            s.drum("snare/center", b, x, 0.3, late=0.008)
        s.drum("flatride/ride", b, 1, 0.22) if b % 2 else None
    comping(s, 1, A_CH, 0.36)
    comping(s, 9, A2_CH, 0.42)
    comping(s, 17, B_CH, 0.32)
    comping(s, 25, A_CH, 0.44)
    keys(s, 1, A_CH, 0.24)
    keys(s, 9, A2_CH, 0.28)
    keys(s, 17, B_CH, 0.36)
    keys(s, 25, A_CH, 0.3)
    lead(s, 1, TUNE_A + END_D, 0.56, ("pizz", "lute"), 0)
    lead(s, 1, TUNE_A[:7] + TUNE_A[13:20], 0.5, ("cello",), 0)
    lead(s, 9, TUNE_A + END_F, 0.6, ("pizz", "lute", "clS"), 12)
    lead(s, 17, TUNE_B, 0.56, ("cl",), 0)
    lead(s, 25, TUNE_A + END_D, 0.66, ("pizz", "cello", "clS", "lute"), 12)
    for b in (2, 10, 26):
        bow(s, b, 0.5 if b == 2 else 0.6)
    for b in (4, 12, 28):
        bow(s, b, 0.5, ((2.5, 33), (3, 40), (3.5, 33)))
    for b in (8, 32):
        bow(s, b, 0.55, ((3, 38),))
    trumpet(s, 18, ((3.5, 67, 0.4), (4, 64, 0.4), (4.5, 60, 0.45)), 0.45)
    trumpet(s, 20, ((3.5, 65, 0.4), (4, 62, 0.4), (4.5, 57, 0.45)), 0.45)
    trumpet(s, 22, ((3.5, 64, 0.4), (4, 60, 0.4), (4.5, 67, 0.45)), 0.45)
    trumpet(s, 24, ((3, 61, 0.4), (3.5, 64, 0.4)), 0.45)
    for b, x, m, v in ((16, 3, 41, 0.5), (16, 4, 36, 0.55), (24, 1, 33 + 12, 0.5), (32, 3, 38, 0.6), (32, 4, 33 + 12, 0.4), (32, 4.5, 33 + 12, 0.5)):
        s.timp(b, x, m, v)
    return s


MENU_LV = dict(kit=-22, bass=-20, lead=-20, lute=-25, wind=-23.5, comp=-26, rh=-25.5, tuba=-26, ans=-26.5, timp=-26)


def table(bpm=96, seed=11):
    s = Song(bpm, 40, seed=seed)
    full = A_CH + A2_CH + B_CH + A_CH + A2_CH[:6] + A_CH[6:]
    bassline(s, 1, full, 0.5, 0.5)
    groove(s, 1, 40, "table", (24,))
    keys(s, 1, full, 0.26)
    comping(s, 1, A_CH, 0.26, "thin")
    comping(s, 17, B_CH, 0.28, "thin")
    comping(s, 33, A_CH, 0.3, "pizz")
    M = TUNE_A[:7]
    lead(s, 9, M, 0.4, ("lute",), 0)
    lead(s, 25, M, 0.36, ("cl",), 0)
    lead(s, 37, [(b - 4, bt, m, l) for b, bt, m, l in TUNE_A if (b, bt) >= (4, 4) and (b, bt) < (5, 4)], 0.34, ("pizz",), 0)
    for b, c in (
        (3, "F9"),
        (7, "A7b"),
        (13, "Bb"),
        (15, "C13"),
        (19, "Am7"),
        (23, "Eb"),
        (29, "Bb"),
        (31, "C13"),
    ):  # small spread chords from the plucked keyboard
        for j, m in enumerate(CH[c][1]):
            s.play("lute", b, 3 + j * 0.5, m, 1.2, 0.3, "lute", rel=0.3)
    for b in (10, 26):
        bow(s, b, 0.36, ((2.5, 38), (3, 41), (3.5, 38)), False)
    s.timp(24, 4, 33 + 12, 0.35)
    s.timp(40, 3, 38, 0.3)
    return s


def win(bpm=100, seed=5):
    s = Song(bpm, 3, seed=seed, loop=False, tail=2.6)
    for x, v in ((3, 0.3), (3.25, 0.2), (3.5, 0.38), (3.75, 0.26), (4, 0.46), (4.25, 0.3), (4.5, 0.56), (4.75, 0.36)):
        s.drum("snare/center", 1, x - 2, v)
    T = [(1, 2, 62, 0.5), (1, 2.5, 62, 0.5), (1, 3, 69, 1.4), (1, 4.5, 71, 0.5), (2, 1, 73, 0.9), (2, 2.5, 76, 0.5), (2, 3, 74, 2.2)]
    lead(s, 1, T, 0.8, ("pizz", "lute", "cello", "harps"))
    H = {(1, 3): [53, 57, 60], (1, 4.5): [55, 59, 62], (2, 1): [57, 61, 64], (2, 2.5): [57, 61, 67], (2, 3): [54, 57, 62]}
    for (b, x), V in H.items():
        ln = 0.8 if (b, x) != (2, 3) else 1.6
        for j, m in enumerate(V):
            s.play("hn", b, x, m, ln, 0.7, "brass", rel=0.12)
        s.play("trS", b, x, V[-1] + 12 if V[-1] + 12 < 80 else V[-1], ln, 0.72, "brass", rel=0.1)
        s.play("trS", b, x, dict([((a, c), m) for a, c, m, _ in T])[(b, x)], ln, 0.75, "brass", rel=0.1)
        r = {(1, 3): 41, (1, 4.5): 43, (2, 1): 45, (2, 2.5): 33, (2, 3): 38}[(b, x)]
        s.play("bass", b, x, r, ln, 0.8, rel=0.2)
        s.play("tuba", b, x, r, 0.6, 0.7, "tuba")
        s.drum("kick/snoff", b, x, 0.7)
        for m in V:
            s.play("rh", b, x, m, ln + 1, 0.4, rel=0.6)
    for b, x, m, v in ((1, 2, 45, 0.4), (1, 2.5, 45, 0.5), (1, 3, 41, 0.7), (2, 1, 45, 0.7), (2, 3, 38, 0.95)):
        s.timp(b, x, m, v)
    s.drum("crash/crash", 2, 3, 0.5)
    s.drum("snare/center", 2, 1, 0.6)
    s.drum("snare/rimshot", 2, 3, 0.5)
    for k, m in (("tuba", 38), ("cello", 50), ("via", 62), ("vio", 74)):
        s.play(k, 3, 1.5, m, 0.5, 0.5, "tuba" if k == "tuba" else "lead", rel=0.4)  # the wink after the bow
    return s


TABLE_LV = dict(kit=-24.5, bass=-20.5, rh=-24.5, comp=-29, lute=-27.5, wind=-28, lead=-29, tuba=-29, timp=-29)
WIN_LV = dict(kit=-22, bass=-21, lead=-19.5, lute=-24, harps=-27, brass=-21.5, tuba=-24, rh=-27, timp=-23)
TONE["brass"] = lambda x: eq(eq(x, "hp", 160), "hs", 4500, -3)
SEND["brass"] = 0.3


def main(only):
    for name, make, levels, loudness in (("menu", menu, MENU_LV, -18), ("hand", table, TABLE_LV, -22.5), ("win", win, WIN_LV, -17)):
        if only and name not in only:
            continue
        x = make().mix(levels, out=loudness)
        if name == "win":
            effects.encode(effects.finish(x.mean(1), *effects.LEVELS["match_won"], 0.0105), effects.OUT / "match_won.mp3")
            continue
        with tempfile.NamedTemporaryFile(suffix=".wav") as wav:
            sf.write(wav.name, np.roll(x, -START[name], axis=0), SR, subtype="FLOAT")
            webm.make(wav.name, OUT / f"{name}.webm", KBPS[name])
            flac = ["-map_metadata", "-1", "-c:a", "flac", "-compression_level", "12", "-sample_fmt", "s16"]
            subprocess.run(["ffmpeg", "-y", "-v", "error", "-i", wav.name, *flac, OUT / f"native/{name}.flac"], check=True)


if __name__ == "__main__":
    main(sys.argv[1:])
