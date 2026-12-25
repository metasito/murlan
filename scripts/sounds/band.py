"""The band behind music.py and the plucked effects: recordings of single notes by real players, many strengths and repeats, played with
human timing in one room. The collections, each at its commit, are listed in sources.py."""

import glob, os, re, subprocess
import numpy as np
from scipy import signal
import soundfile as sf
from sources import SOURCES as R, SR

NN = {n: i for i, n in enumerate(["c", "db", "d", "eb", "e", "f", "gb", "g", "ab", "a", "bb", "b"])} | {"c#": 1, "d#": 3, "f#": 6, "g#": 8, "a#": 10}
_c = {}


def rd(p):
    if p not in _c:
        try:
            x, s = sf.read(p, always_2d=True, dtype="float32")
            assert len(x) > 200
        except Exception:
            x = np.frombuffer(
                subprocess.run(["ffmpeg", "-v", "error", "-i", p, "-f", "f32le", "-ac", "2", "-ar", str(SR), "-"], capture_output=True).stdout,
                np.float32,
            ).reshape(-1, 2)
            s = SR
        if x.shape[1] == 1:
            x = np.repeat(x, 2, 1)
        x = x[:, :2]
        if s != SR:
            from math import gcd

            g = gcd(s, SR)
            x = signal.resample_poly(x, SR // g, s // g, axis=0).astype(np.float32)
        _c[p] = x
    return _c[p]


_p = {}


def f0(p, lo=26, hi=100):
    """measured pitch in midi (autocorrelation of the settled note)"""
    if p in _p:
        return _p[p]
    x = rd(p).mean(1)
    i = int(np.argmax(np.abs(x)))
    y = x[i + int(0.04 * SR) : i + int(0.04 * SR) + SR // 2]
    if len(y) < SR // 10:
        y = x[i:]
    y = y * np.hanning(len(y))
    n = len(y)
    a = np.fft.irfft(np.abs(np.fft.rfft(y, 2 * n)) ** 2)[:n]
    a /= a[0] + 1e-9
    L0, L1 = int(SR / 440 / 2 ** ((hi - 69) / 12)), min(n - 2, int(SR / (440 * 2 ** ((lo - 69) / 12))))
    s = a[L0:L1]
    pk, _ = signal.find_peaks(s)
    if not len(pk):
        _p[p] = None
        return None
    m = s[pk].max()
    k = pk[np.argmax(s[pk] > 0.88 * m)] + L0
    d = (a[k - 1] - a[k + 1]) / (2 * (a[k - 1] - 2 * a[k] + a[k + 1]) + 1e-12)
    _p[p] = float(69 + 12 * np.log2(SR / (k + d) / 440))
    return _p[p]


class Inst:
    """files -> {strength:{written note:[repeats]}}; the written note's octave is corrected from the measured pitch"""

    def __init__(s, pat, rx, vels=None, trim=1.0, octave=0, tune=True, keep=lambda b: True):
        s.z = {}
        s.g = trim
        s.rr = {}
        off = []
        for p in sorted(glob.glob(R + pat)):
            b = os.path.basename(p).lower()
            m = re.search(rx, b)
            if not m or not keep(b) or len(rd(p)) < 2000:
                continue
            d = m.groupdict()
            n = NN[d["n"]] + 12 * (int(d["o"]) + 1) + octave
            v = vels[d["v"]] if vels else 0
            s.z.setdefault(v, {}).setdefault(n, []).append(p)
        assert s.z, pat
        s.det = {}
        if tune:
            for v in s.z:
                for n, L in s.z[v].items():
                    for p in L:
                        q = f0(p)
                        if q is not None:
                            off.append(q - n)
            s.shift = 12 * round(float(np.median(off)) / 12)
            s.tune = True
        else:
            s.shift = 0
            s.tune = False

    def cents(s, p, n):
        if not s.tune:
            return 0.0
        q = f0(p)
        if q is None:
            return 0.0
        d = q - (n + s.shift)
        d -= 12 * round(d / 12)
        return d if abs(d) < 0.6 else 0.0

    def note(s, m, vel, sec, rel=0.12, rng=None):
        L = sorted(s.z)
        v = L[min(len(L) - 1, int(vel * len(L) * 0.999))]
        Z = s.z[v]
        w = min(Z, key=lambda n: abs(n + s.shift - m) + 0.01 * (n + s.shift < m))
        A = Z[w]
        k = s.rr.get((v, w), 0)
        s.rr[(v, w)] = k + 1
        p = A[k % len(A)]
        x = rd(p)
        a = np.abs(x).max(1)
        on = int(np.argmax(a > a.max() * 0.02))
        x = x[max(0, on - 72) :]
        r = 2 ** ((m - (w + s.shift + s.cents(p, w))) / 12)
        N = int(min(len(x) / r - 4, (sec + rel) * SR))
        t = np.arange(N) * r
        i = t.astype(int)
        f = (t - i)[:, None].astype(np.float32)
        i = np.clip(i, 1, len(x) - 3)
        A_, b, c, d = x[i - 1], x[i], x[i + 1], x[i + 2]
        y = b + 0.5 * f * (c - A_ + f * (2 * A_ - 5 * b + 4 * c - d + f * (3 * (b - c) + d - A_)))
        y = y.copy()
        y[:48] *= np.linspace(0, 1, 48)[:, None]
        q = min(int(rel * SR), N)
        y[N - q :] *= (np.cos(np.linspace(0, np.pi / 2, q)) ** 2)[:, None]
        return y * s.g * (0.35 + 0.65 * vel)


class Drums:
    """one kit, four microphones; the recorded level differences between strengths are kept"""

    def __init__(s, mics=dict(oh=0.8, room=0.5, snaremic=0.55, kickmic=0.6)):
        s.m = mics
        s.b = R + "virtuosity_drums/Samples/"
        s.i = {}

    def hit(s, kind, vel, rng):
        d, a = kind.split("/")
        F = s.i.get(kind)
        if F is None:
            G = {}
            for p in glob.glob(f"{s.b}oh/{d}/oh_{d}_{a}_*"):
                G.setdefault(int(re.search(r"_vl(\d+)", p)[1]) if "_vl" in p else 1, []).append(p)
            F = s.i[kind] = [sorted(G[k]) for k in sorted(G)]
            assert F, kind
        j = int(np.clip(round(vel * (len(F) - 1) + rng.normal(0, 0.6 if len(F) > 9 else 0.15)), 0, len(F) - 1))
        k = s.i.get(("n", kind, j), int(rng.integers(9)))
        s.i[("n", kind, j)] = k + 1
        g0 = 1.0 if len(F) > 9 else 0.55 + 0.45 * vel
        p = F[j][k % len(F[j])]
        o = None
        for m, g in s.m.items():
            q = p.replace("/Samples/oh/", f"/Samples/{m}/").replace(f"/oh_{d}_", f"/{m}_{d}_")
            if not os.path.exists(q):
                continue
            x = rd(q) * g * g0
            if o is None:
                o = x.copy()
            else:
                n = max(len(o), len(x))
                o = np.pad(o, ((0, n - len(o)), (0, 0))) + np.pad(x, ((0, n - len(x)), (0, 0)))
        return o

    def perc(s, name, vel, rng):
        F = s.i.get("p" + name)
        if F is None:
            F = s.i["p" + name] = sorted(glob.glob(f"{s.b}perc/oh/{name}/*"))
            assert F, name
        V = sorted({re.search(r"v(?:l)?(\d)", os.path.basename(p))[1] if re.search(r"v(?:l)?(\d)", os.path.basename(p)) else "1" for p in F})
        v = V[min(len(V) - 1, int(vel * len(V) * 0.999))]
        G = [p for p in F if re.search(r"v(?:l)?" + v, os.path.basename(p))] or F
        return rd(G[rng.integers(len(G))]) * (0.4 + 0.6 * vel)


def room(sec=0.55, pre=0.011, bright=5200, seed=5):
    """a small panelled hall: discrete early reflections, then a dense tail that loses its top first"""
    r = np.random.default_rng(seed)
    n = int((sec * 1.5 + pre) * SR)
    t = np.arange(n) / SR
    h = np.zeros((n, 2))
    for c in (0, 1):
        w = r.normal(size=n)
        for lo, hi, k in ((120, 500, 1.1), (500, 2000, 1.0), (2000, bright, 0.62)):
            y = signal.sosfilt(signal.butter(2, [lo, hi], "band", fs=SR, output="sos"), w)
            h[:, c] += y * 10 ** (-3 * t / (sec * k))
        h[: int(pre * SR), c] = 0
        q = np.minimum(1, np.maximum(0, (t - pre) / 0.03))
        h[:, c] *= q
        for k in range(9):
            d = int((pre * 0.6 + r.uniform(0.003, 0.045)) * SR)
            h[d, c] += r.choice([-1, 1]) * 0.9 * np.exp(-k * 0.22) * 3
    return h / np.sqrt((h**2).sum(0))


def pan(x, p):
    m = x if x.ndim == 2 else x[:, None].repeat(2, 1)
    a = (p + 1) * np.pi / 4
    return m * np.array([np.cos(a), np.sin(a)]) * 1.414


def eq(x, kind, f, g=0, q=0.8):
    A = 10 ** (g / 40)
    w = 2 * np.pi * f / SR
    c, s = np.cos(w), np.sin(w)
    al = s / (2 * q)
    if kind == "pk":
        b = [1 + al * A, -2 * c, 1 - al * A]
        a = [1 + al / A, -2 * c, 1 - al / A]
    elif kind == "hp":
        b = [(1 + c) / 2, -(1 + c), (1 + c) / 2]
        a = [1 + al, -2 * c, 1 - al]
    elif kind == "lp":
        b = [(1 - c) / 2, 1 - c, (1 - c) / 2]
        a = [1 + al, -2 * c, 1 - al]
    elif kind == "hs":
        r = 2 * np.sqrt(A) * al
        b = [A * ((A + 1) + (A - 1) * c + r), -2 * A * ((A - 1) + (A + 1) * c), A * ((A + 1) + (A - 1) * c - r)]
        a = [(A + 1) - (A - 1) * c + r, 2 * ((A - 1) - (A + 1) * c), (A + 1) - (A - 1) * c - r]
    else:
        r = 2 * np.sqrt(A) * al
        b = [A * ((A + 1) - (A - 1) * c + r), 2 * A * ((A - 1) - (A + 1) * c), A * ((A + 1) - (A - 1) * c - r)]
        a = [(A + 1) + (A - 1) * c + r, -2 * ((A - 1) + (A + 1) * c), (A + 1) + (A - 1) * c - r]
    return signal.lfilter(np.array(b) / a[0], np.array(a) / a[0], x, axis=0)


def comp(x, thr=-20, ratio=2.0, att=0.02, rel=0.18, knee=6, wrap=True):
    """soft bus compression, run twice over a loop so that its start hears its end"""
    y = np.concatenate([x, x]) if wrap else x
    e = signal.lfilter([1 - np.exp(-1 / (0.01 * SR))], [1, -np.exp(-1 / (0.01 * SR))], (y**2).mean(1))
    L = 10 * np.log10(e + 1e-9)[::48]
    o = np.zeros(len(L))
    g = 0.0
    d = L - thr
    G = np.where(d < -knee / 2, 0, np.where(d > knee / 2, d, (d + knee / 2) ** 2 / (2 * knee))) * (1 / ratio - 1)
    ka, kr = np.exp(-1 / (att * 1000)), np.exp(-1 / (rel * 1000))
    for i, v in enumerate(G):
        g = (ka if v < g else kr) * g + (1 - (ka if v < g else kr)) * v
        o[i] = g
    y = y * 10 ** (np.interp(np.arange(len(y)), np.arange(len(L)) * 48, o) / 20)[:, None]
    return y[len(x) :] if wrap else y


VS = "VSCO-2-CE/"
VC = "VCSL/"


def insts():
    t3 = {"1": 1, "2": 2, "3": 3}
    q = r"_(?P<n>[a-g]#?)(?P<o>\d)_v(?P<v>\d)"
    I = dict(
        bass=Inst("karoryfer.meatbass/Samples/pizz/*.wav", r"^(?P<n>[a-g]b?)(?P<o>\d)_vl(?P<v>\d)_", {"1": 1, "2": 2, "3": 3, "4": 4}),
        cello=Inst("karoryfer-bigcat.cello/Samples/pizzcato/*.wav", r"^(?P<n>[a-g]b?)(?P<o>\d)_"),
        tuba=Inst("karoryfer.war-tuba/Samples/*_ss_*.wav", r"^(?P<n>[a-g]b?)(?P<o>\d)_ss_vl(?P<v>\d)_rr\d_cnd", t3),
        lute=Inst(VC + "Chordophones/Zithers/Harpsichord, English/Sustains/Lute/*.wav", r"_(?P<n>[a-g]#?)(?P<o>\d)[_.]"),
        harps=Inst(VC + "Chordophones/Zithers/Harpsichord, French/Sustains/*.wav", r"_(?P<n>[a-g]#?)(?P<o>\d)_"),
        vio=Inst(VS + "Strings/Violin Section/Pizz/*.wav", q, t3),
        via=Inst(VS + "Strings/Viola Section/pizz/*.wav", q, t3),
        vcs=Inst(VS + "Strings/Cello Section/pizzT/*.wav", q, t3),
        clS=Inst(VS + "Woodwinds/Clarinet/stac/*.wav", q, t3),
        cl=Inst(VS + "Woodwinds/Clarinet/susLong/*.wav", q, t3),
        bsn=Inst(VS + "Woodwinds/Bassoon/stac/*.wav", q, t3),
        trH=Inst(VS + "Brass/Trumpet/harmonM-sus/*.wav", q, t3),
        trS=Inst(VS + "Brass/Trumpet/stac/*.wav", q, t3),
        hn=Inst(VS + "Brass/F Horn/stac/*.wav", q, t3),
        rh=Inst("jlearman.jRhodes3d/jRhodes3d-st/*.flac", r"__(?P<n>[a-g]#?)(?P<o>\d)_(?P<v>\d)", {str(i): i for i in range(1, 7)}),
    )
    return I
