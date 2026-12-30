"""The recordings everything is made from, and a sampler that plays an instrument out of them.

Every collection is CC0 1.0 for what is made with it (docs/engineering/MUSIC.md). SOUND_SOURCES names the folder they are cloned into, each at its commit:

    git clone https://github.com/sgossner/VCSL && git -C VCSL checkout c1ea7bcc3c7309650ab0da9d15c9cd1fbc4a4c7e
    git clone https://github.com/sgossner/VSCO-2-CE && git -C VSCO-2-CE checkout 440300901dfe9275fd84e0b7763af1f8443ae62e
    git clone https://github.com/iwenzhou/kenney && git -C kenney checkout b7729283e47d38f203d85560cfda5b2c1fd6fc7e

and, for the band, from https://github.com/sfzinstruments/<name>:

    karoryfer.meatbass ac9e859564bda286ab5ec672d00ff1aa2fef2895
    karoryfer-bigcat.cello 6fd75fbfc1dbb3109bf26220ba1adea46188a18b
    karoryfer.war-tuba 5b62dd6ef6b00281bb734769e44a63f5e013018a
    virtuosity_drums 9f04cf9a734527edfbb0a4eee1f674e45bbf71bc
    jlearman.jRhodes3d 4508215a0ec6613a2af19d6f4dc7b329e0e7bba0
"""

import glob
import os
import pathlib
import re
import subprocess

import numpy as np

SR = 48000
ROOT = pathlib.Path(__file__).resolve().parents[2]
SOURCES = os.environ["SOUND_SOURCES"].rstrip("/") + "/"
VCSL = SOURCES + "VCSL/"
VSCO = SOURCES + "VSCO-2-CE/"
CASINO = SOURCES + "kenney/Audio (295 files)/Casino sounds (50 sounds)/"
STRUCK = VCSL + "Idiophones/Struck Idiophones/"
DRUMS = VCSL + "Membranophones/Struck Membranophones/"
STEPS = {n: i for i, n in enumerate(["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"])}


def load(path, rate=SR, channels=1):
    raw = subprocess.run(
        ["ffmpeg", "-v", "error", "-i", str(path), "-f", "f32le", "-ac", str(channels), "-ar", str(rate), "-"],
        capture_output=True,
        check=True,
    ).stdout
    x = np.frombuffer(raw, np.float32).astype(np.float64)
    return x if channels == 1 else x.reshape(-1, channels)


def midi(name):
    step, octave = re.fullmatch(r"([A-G]#?)(-?\d)", name).groups()
    return STEPS[step] + 12 * (int(octave) + 1)


def pitch(x, guess):
    """The recording's own pitch near the note its file is named for, in any octave: names are out by one in some folders."""
    i = int(np.argmax(np.abs(x)))
    y = x[i + int(0.03 * SR) : i + int(0.03 * SR) + SR // 2]
    if len(y) < SR // 8:
        y = x[i:]
    n = 1 << 17
    w = np.abs(np.fft.rfft(y * np.hanning(len(y)), n))
    f = np.fft.rfftfreq(n, 1 / SR)
    best = (-1, 0)
    for octave in range(-2, 3):
        c = 440 * 2 ** ((guess + 12 * octave - 69) / 12)
        lo, hi = np.searchsorted(f, [c * 2 ** (-0.8 / 12), c * 2 ** (0.8 / 12)])
        if hi >= len(w) or c < 25:
            continue
        k = lo + int(np.argmax(w[lo:hi]))
        best = max(best, (w[k], f[k]))
    return 69 + 12 * np.log2(best[1] / 440)


class Instrument:
    def __init__(self, pattern, layers=None, layer_name=None):
        self.zones, self.cache = {}, {}
        for path in sorted(glob.glob(pattern)):
            name = os.path.basename(path)
            note = re.search(r"_([A-G]#?\d)_", name)
            if note:
                layer = layers[re.search(layer_name, name)[1]] if layers else 1
                self.zones.setdefault(layer, []).append((path, midi(note[1])))
        assert self.zones, pattern

    def recording(self, path, named):
        if path not in self.cache:
            x = load(path, SR, 2)
            m = x.mean(1)
            peak = np.abs(m).max()
            on = int(np.argmax(np.abs(m) > peak * 0.01))
            off = pitch(m, named) - named
            x = x[max(0, on - 48) :].copy()
            x[:48] *= np.linspace(0, 1, 48)[:, None]
            self.cache[path] = (x / peak, named + 12 + off - 12 * round(off / 12))
        return self.cache[path]

    def note(self, m, level=1.0, layer=None, sec=4.0, release=0.15):
        layers = sorted(self.zones)
        v = layer if layer in self.zones else layers[min(len(layers) - 1, int(level * len(layers)))]
        _, path, named = min((abs(self.recording(p, n)[1] - m), p, n) for p, n in self.zones[v])
        x, own = self.recording(path, named)
        r = 2 ** ((m - own) / 12)
        n = min(int(len(x) / r), int((sec + release) * SR))
        t = np.arange(n) * r
        i = np.minimum(t.astype(int), len(x) - 3)
        f = (t - i)[:, None]
        a, b, c, d = x[np.maximum(i - 1, 0)], x[i], x[i + 1], x[np.minimum(i + 2, len(x) - 1)]
        y = b + 0.5 * f * (c - a + f * (2 * a - 5 * b + 4 * c - d + f * (3 * (b - c) + d - a)))
        k = min(int(release * SR), n)
        y[n - k :] *= np.cos(np.linspace(0, np.pi / 2, k))[:, None] ** 2
        return y * level


def marimba():
    return Instrument(STRUCK + "Marimba/*.wav", dict(soft=0, med=1, loud=2), r"_(loud|med|soft)_")


def vibraphone():
    return Instrument(STRUCK + "Vibraphone/Soft Mallets/*.wav")


def glockenspiel():
    return Instrument(STRUCK + "Glockenspiel/*.wav", dict(soft=0, medium=1, loud=2), r"_(loud|medium|soft)_")


def chimes():
    return Instrument(STRUCK + "Hand Chimes/*.wav")


def contrabass():
    return Instrument(VSCO + "Strings/Solo Contrabass/Pizz/*_v1_rr1.wav")


def cello():
    return Instrument(VSCO + "Strings/Cello Section/pizzT/*.wav")
