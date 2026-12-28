"""Every effect of assets/sounds: felt and ivory. Real cards, mallets on wood and metal bars, plucked strings, a hand on a drum skin.

SOUND_SOURCES=<folder> python3 scripts/sounds/effects.py [name ...]
"""

import glob
import subprocess
import sys
import tempfile

import numpy as np
import soundfile as sf
from scipy import signal

import band
import sources
from dsp import bell, lufs, pass_filter, shelf, through
from sources import CASINO, DRUMS, ROOT, SR, STRUCK, VSCO, load, midi

OUT = ROOT / "assets/sounds"
MP3_RATE = 44100
CEILING = 0.80
rng = np.random.default_rng(11)

# Integrated loudness before the lift below, and how loud the loudest 50 ms is through a phone's small speaker.
LEVELS = {
    "select": (-29, -27.35), "play": (-26.5, -23.25), "combo": (-23.2, -19.6), "pass": (-26, -26.05), "bomb": (-19.2, -21.0),
    "deal": (-28.5, -25.5), "dealt": (-29.5, -27.5), "fanned": (-28, -25.5), "exchange": (-26, -20.15), "turn": (-21.5, -14.95), "clock_running_out": (-25, -16.75),
    "round_won": (-20.5, -14.45), "round_lost": (-22, -20.05), "round_neutral": (-25.8, -26.45), "match_won": (-17.6, -40),
    "match_lost": (-19.8, -16.35), "trick_start": (-25, -22.15), "trick_win": (-22.8, -20.85), "reject": (-20.5, -17.25),
    "climb": (-22.5, -21), "run": (-21.6, -18.6), "run_long": (-20.7, -17.6), "royal": (-18.4, -15.4),
    "seat_fill": (-23, -19.95), "room_full": (-20.5, -16.65), "reconnected": (-22.5, -17.65),
}  # fmt: skip
TAKES = {"select": 4, "play": 4, "combo": 2, "pass": 2, "dealt": 4}


class Mix:
    def __init__(self, sec):
        self.x = np.zeros(int(sec * SR))

    def add(self, y, t=0.0, gain=1.0):
        i = int(round(t * SR))
        k = min(len(y), len(self.x) - i)
        if k > 0:
            self.x[i : i + k] += y[:k] * gain
        return self


def clock(sec):
    return np.arange(int(sec * SR)) / SR


def fades(x, attack=0.001, release=0.02):
    x = x.copy()
    n = max(1, int(attack * SR))
    x[:n] *= np.linspace(0, 1, n)
    n = min(len(x), int(release * SR))
    x[-n:] *= np.cos(np.linspace(0, np.pi / 2, n)) ** 2
    return x


def dying(x, tau, sec=None):
    x = x if sec is None else x[: int(sec * SR)]
    return x * np.exp(-np.arange(len(x)) / SR / tau)


def envelope(x, rate, window):
    n = max(1, int(window * rate))
    return np.sqrt(np.maximum(0, np.convolve(x * x, np.ones(n) / n, "same")))


_recordings = {}


def recording(name, start=0.0, end=None):
    """A stretch of a table recording, its room hiss pushed down between the sounds."""
    if name not in _recordings:
        x = through(load(CASINO + name + ".ogg"), pass_filter("hp", 90))
        gate = np.clip(envelope(x, SR, 0.008) / (np.abs(x).max() * 10 ** (-46 / 20)), 0, 1) ** 2
        _recordings[name] = x * np.maximum(np.minimum(1, signal.sosfiltfilt(pass_filter("lp", 60, 1), gate)), 0)
    x = _recordings[name][int(start * SR) : None if end is None else int(end * SR)]
    return x / np.abs(x).max()


CARDS = [("cardPlace1", 0.165), ("cardSlide1", 0.155), ("cardSlide3", 0.080), ("cardSlide6", 0.170), ("cardSlide2", 0.066)]


def card(i, before, after, tau):
    """One card: a breath of slide, then its slap; after it the room is let go quickly. Returns when the slap falls, too."""
    name, near = CARDS[i]
    recording(name)
    x = _recordings[name]
    w = int(0.02 * SR)
    hit = int(near * SR)
    hit = hit - w + int(np.argmax(np.abs(x[hit - w : hit + w])))
    a = max(0, hit - int(before * SR))
    y = x[a : hit + int(after * SR)].copy()
    y /= np.abs(y).max()
    h = hit - a
    t = np.arange(len(y) - h) / SR
    y[h:] *= np.exp(-np.maximum(0, t - 0.012) / tau)
    return fades(y, min(before * 0.6, 0.02), 0.03), h / SR


def flick(i):
    """One card of a real fan, let go by a thumb."""
    recording("cardFan1")
    x = _recordings["cardFan1"]
    j = int([0.158, 0.198, 0.268, 0.300, 0.332, 0.372][i % 6] * SR)
    k = j + int(np.argmax(np.abs(x[j : j + int(0.03 * SR)])))
    y = x[max(0, k - int(0.004 * SR)) : k + int(0.07 * SR)].copy()
    y /= np.abs(y).max()
    return fades(y * np.exp(-np.maximum(0, np.arange(len(y)) / SR - 0.008) / 0.016), 0.0012, 0.02)


def swish(sec, crest, seed, low=1800, high=7500):
    """A card's air over felt, loudest at `crest` of its length."""
    t = clock(sec) / sec
    y = through(np.random.default_rng(seed).standard_normal(len(t)), pass_filter("bp", [low, high], 1))
    return y * np.where(t < crest, (t / crest) ** 1.6, ((1 - t) / (1 - crest)) ** 2.2) / np.abs(y).max()


def struck(path, high_pass=30):
    x = through(load(path), pass_filter("hp", high_pass))
    m = np.abs(x)
    x = x[max(0, int(np.argmax(m > m.max() * 0.03)) - 24) :]
    return x / np.abs(x).max()


def hits(pattern):
    return [struck(p) for p in sorted(glob.glob(pattern))]


def felt(i, tau, sec):
    """A hand on a muted drum: the cloth under whatever falls on it."""
    x = hits(DRUMS + "Frame Drum/HDrumL_HitMuted_v2*")[i % 2]
    return dying(through(x, pass_filter("lp", 900), shelf(140, -3, "low")), tau, sec)


def thump(start, end, tau, sec, drop=0.03, drive=1.0):
    """A sine falling onto its note, driven, so that it has harmonics a phone can play."""
    t = clock(sec)
    y = np.sin(2 * np.pi * np.cumsum(end + (start - end) * np.exp(-t / drop)) / SR) * np.exp(-t / tau) * np.minimum(1, t / 0.0015)
    return fades(np.tanh(y * drive) / np.tanh(drive), 0.0004, 0.03)


def room(x, rt=0.8, wet=0.20, low=250, high=5000, seed=2):
    n, pre = int(rt * SR * 1.1), int(0.006 * SR)
    h = np.random.default_rng(seed).standard_normal(n) * 10 ** (-3 * np.arange(n) / SR / rt)
    h = through(h, pass_filter("bp", [low, high], 1))
    h[:240] *= np.linspace(0, 1, 240)
    w = signal.fftconvolve(x, h / np.sqrt((h**2).sum()))
    out = np.zeros(len(w) + pre)
    out[pre:] = w * wet
    out[: len(x)] += x
    return out[: len(x) + int(rt * SR)]


_instruments = {}


def instrument(name):
    if name not in _instruments:
        _instruments[name] = getattr(sources, name)()
    return _instruments[name]


def together(*parts):
    y = np.zeros(max(map(len, parts)))
    for p in parts:
        y[: len(p)] += p
    return y


def tone(note, level, sec, up=0):
    """A marimba bar with a vibraphone's under it."""
    m = midi(note) + up
    a = instrument("marimba").note(m, 1, layer=1 if level > 0.45 else 0, sec=sec, release=0.2).mean(1)
    b = instrument("vibraphone").note(m, 1, sec=sec, release=0.35).mean(1)
    return together(a * 0.8, b * 0.42) * level


def octave(note, level, sec, upper=0.9, tau=9.0):
    """A low note with its octave over it, which is the part of it a phone can play."""
    return dying(together(tone(note, level * 0.8, sec), tone(note, level * upper, sec * 0.9, 12)), tau)


def chime(note, level, sec):
    return through(instrument("chimes").note(midi(note), 1, sec=sec, release=0.5).mean(1), shelf(5000, -4)) * level


def low(note, level, sec):
    return through(instrument("cello").note(midi(note), 1, sec=sec, release=0.25).mean(1), shelf(2500, -5)) * level


def chord(notes, level, sec):
    y = Mix(sec + 0.6)
    for i, n in enumerate(notes):
        y.add(instrument("vibraphone").note(midi(n), 1, sec=sec, release=0.55).mean(1), i * 0.016)
    return y.x * level / len(notes) ** 0.5


def select(i):
    m = Mix(0.24).add(through(flick(i), pass_filter("hp", 300), bell(5200, 2.5, 0.8), shelf(9500, -3)))
    return m.add(swish(0.07, 0.25, 50 + i, 2500, 8000), 0.004, 0.10).add(felt(i, 0.012, 0.06), 0.001, 0.10).x


def play(i):
    y, hit = card(i, 0.024, 0.15, 0.038)
    m = Mix(0.24).add(through(y, shelf(240, -4.5, "low"), shelf(3200, 4), bell(420, -2)))
    return m.add(felt(i, 0.03, 0.12), hit - 0.0005, 0.20).x


def combo(i):
    m = Mix(0.46)
    fan = [
        [(0, 0.0, 0.08), (3, 0.017, 0.09), (1, 0.036, 1.0), (2, 0.071, 0.5), (3, 0.098, 0.28)],
        [(3, 0.0, 0.08), (1, 0.019, 0.09), (0, 0.040, 1.0), (4, 0.068, 0.42), (2, 0.100, 0.30)],
    ][i]
    weight = 0
    for which, t, gain in fan:
        y, hit = card(which, 0.012 if t else 0.02, 0.15, 0.034)
        m.add(through(y, shelf(240, -3.5, "low"), shelf(3200, 4)), t + (0.02 - hit), gain)
        weight = t + 0.02 if gain == 1 else weight
    m.add(dying(plucked("D4", "A4"), 0.09, 0.3), weight - 0.002, 0.42)
    return m.add(felt(i, 0.04, 0.16), weight, 0.32).add(thump(190, 110, 0.03, 0.2, 0.012), weight, 0.16).add(swish(0.13, 0.7, 70 + i), 0, 0.05).x


def player(name, note, level, sec, release=0.2):
    """One note of the band that plays the music (band.py)."""
    if name not in _instruments:
        _instruments.update(band.insts())
    x = _instruments[name].note(midi(note), level, sec, release).mean(1)
    return x / np.abs(x).max() * level


def plucked(*notes, level=0.7, sec=0.5, roll=0.0):
    """Violas pizzicato with the harpsichord's lute stop, low to high."""
    m = Mix(sec + 0.3 + roll * len(notes))
    for i, n in enumerate(notes):
        m.add(player("via", n, level, sec), i * roll).add(player("lute", n, level, sec), i * roll + 0.002, 0.3)
    return m.x / len(notes) ** 0.5


def climb():
    """The note of one card of a run, on the way up to its landing."""
    return dying(plucked("A4", sec=0.3), 0.08, 0.3)


def fan_down(m, cards, at):
    for k, (which, gain) in enumerate(cards):
        y, hit = card(which, 0.012, 0.13, 0.03)
        m.add(through(y, shelf(3200, 3)), at + k * 0.024 - hit, gain)
    return m.add(felt(0, 0.05, 0.2), at, 0.3)


def run():
    """Five cards or more: the slap, and the chord the climb arrives on."""
    m = fan_down(Mix(0.9), ((1, 0.8), (0, 0.4), (3, 0.3)), 0.02)
    m.add(plucked("D4", "F4", "A4", "D5", sec=0.5, roll=0.012), 0.018, 0.75).add(player("cello", "D3", 0.7, 0.5), 0.018, 0.4)
    return fades(room(m.x, 0.5, 0.16)[: int(0.62 * SR)], 0.0001, 0.3)


def run_long():
    """Twelve cards or more: the same chord wider, and the muted trumpet over it."""
    m = fan_down(Mix(1.3), ((1, 0.8), (0, 0.45), (3, 0.35), (2, 0.3)), 0.02)
    m.add(plucked("D4", "F4", "A4", "D5", sec=0.6, roll=0.012), 0.018, 0.75).add(player("cello", "D3", 0.8, 0.6), 0.018, 0.5)
    m.add(player("trH", "A4", 0.6, 0.1, 0.08), 0.03, 0.34).add(player("trH", "D5", 0.6, 0.32, 0.2), 0.17, 0.42)
    m.add(plucked("D4", "A4", "D5", sec=0.5, roll=0.01), 0.17, 0.45)
    return fades(room(m.x, 0.6, 0.18)[: int(0.95 * SR)], 0.0001, 0.4)


def royal():
    """The bow (music.py) in little, its leap on the heavy pulse of `LANDING_PULSES.royal` and its B on the light one."""
    m = fan_down(Mix(2.2), ((1, 0.7), (0, 0.45), (3, 0.4), (2, 0.35), (4, 0.3)), 0.02)
    tune = (("D4", 0, 0.1), ("D4", 0.097, 0.1), ("A4", 0.194, 0.16), ("B4", 0.354, 0.09), ("C5", 0.45, 0.13), ("E4", 0.6, 0.11), ("D5", 0.74, 0.6))
    for note, t, sec in tune:
        m.add(plucked(note, level=0.8, sec=sec + 0.3), 0.018 + t, 0.6).add(player("cello", note[0] + "3", 0.7, sec + 0.2), 0.018 + t, 0.35)
        m.add(player("trH", note, 0.7, sec, 0.12), 0.018 + t, 0.34)
    for notes, t in ((("D4", "F4", "A4"), 0), (("F4", "A4", "D5"), 0.194), (("D4", "F4", "A4", "D5"), 0.74)):
        m.add(plucked(*notes, sec=0.6, roll=0.008), 0.018 + t, 0.5)
    for note, t, level in (("D2", 0, 0.7), ("A2", 0.194, 0.6), ("D2", 0.74, 0.9)):
        m.add(player("tuba", note, 0.7, 0.3), 0.018 + t, 0.3 * level).add(player("bass", note, 0.8, 0.5), 0.018 + t, 0.5 * level)
    return fades(room(m.x, 0.7, 0.2)[: int(1.6 * SR)], 0.0001, 0.6)


def pass_(i):
    """Two knuckles on the table."""
    wood, skin = hits(STRUCK + "Cajon/Cajon_hit1_mp_*"), hits(DRUMS + "Frame Drum/HDrumS_HitMuted_v3*")
    knock = through(dying(wood[i % len(wood)], 0.03, 0.2), pass_filter("hp", 150), pass_filter("lp", 2400), bell(420, 5, 0.8))
    knock = together(knock, through(dying(skin[i % len(skin)], 0.035, 0.2), pass_filter("hp", 160), pass_filter("lp", 2400)) * 0.55)
    return Mix(0.26).add(knock).add(felt(i, 0.03, 0.15), 0, 0.22).add(knock[: int(0.12 * SR)], 0.082, 0.42).x


# The bomb's second pulse in `LANDING_PULSES`.
AGAIN = 0.194


def bomb():
    """Four cards slam as one with their whole weight, on the heavy pulse of `LANDING_PULSES.bomb`; the table takes it once more, and bells ring out of it."""
    sec, boom = 1.46, 0.004
    m = Mix(sec)
    for which, t, gain in [(2, 0, 0.62), (0, 0.006, 0.5), (3, 0.013, 0.36), (1, 0.021, 0.3)]:
        y, hit = card(which, 0.003, 0.16, 0.05)
        m.add(through(y, shelf(5000, 2)), max(0, boom + t - hit), gain)
    m.add(thump(150, 70, 0.09, 0.4, 0.03), boom + AGAIN, 0.34)
    m.add(through(np.tanh(3 * thump(300, 140, 0.07, 0.3, 0.025)), pass_filter("bp", [180, 1100], 1)), boom + AGAIN, 0.2)
    left = sec - boom
    big = fades(dying(struck(VSCO + "VSCO 1 Percussion/drums/other/ethnic/giant/mallet/EthnicLargeMallet_hit_ff_1.wav", 25), 0.42, left), 0.0004, 0.1)
    bass = fades(dying(struck(DRUMS + "Bass Drum 2/bassdrum_hit_ff.wav", 25), 0.5, left), 0.0004, 0.1)
    m.add(together(through(big, shelf(1800, -4)) * 0.75, through(bass, pass_filter("lp", 700)) * 0.55), boom, 0.95)
    m.add(thump(128, 52, 0.24, 1.0, 0.045, 1.8), boom, 0.62)
    # The same fall an octave and a half up: what a small speaker keeps of it.
    m.add(through(np.tanh(3 * thump(300, 130, 0.10, 0.45, 0.03)), pass_filter("bp", [180, 1100], 1)), boom, 0.30)
    m.add(through(np.tanh(5 * thump(620, 290, 0.13, 0.5, 0.035)), pass_filter("bp", [380, 1900], 1)), boom, 0.42)
    t = clock(0.45)
    c = through(np.random.default_rng(4).standard_normal(len(t)), pass_filter("bp", [420, 2100], 1))
    m.add(c / np.abs(c).max() * np.exp(-t / 0.055) * np.minimum(1, t / 0.002), boom, 0.62)
    bells = Mix(sec)
    for t, note, level in [(0.085, "C6", 0.6), (0.135, "F6", 0.5), (0.21, "A5", 0.55), (0.29, "C7", 0.3), (0.385, "G6", 0.32), (0.50, "F6", 0.22)]:
        z = instrument("glockenspiel").note(midi(note), 1, layer=0, sec=0.45, release=0.2).mean(1)
        bells.add(through(z, shelf(6500, -5)), boom + t, 0.11 * level)
    n = int(sec * SR)
    return room(m.x, 0.9, 0.13, 80, 2600, 8)[:n] + room(bells.x, 0.8, 0.35, 500, 6000, 9)[:n]


def deal():
    """The pack parted, its halves let run into each other by two thumbs, and squared: the shuffle of `packPose` (components/table/dealPose.ts)."""
    m = Mix(0.62).add(swish(0.20, 0.45, 5, 900, 4200), 0, 0.035)
    for r in range(17):
        k = r / 16
        t = 0.165 + 0.225 * (k + 0.10 * np.sin(2 * np.pi * k)) + rng.normal(0, 0.0015)
        m.add(through(flick(r), pass_filter("hp", 260), pass_filter("lp", 6500, 1), shelf(3500, -6)), t, (0.16 + 0.16 * np.sin(np.pi * k)) * rng.uniform(0.8, 1.15))
    y, hit = card(3, 0.03, 0.10, 0.022)
    m.add(through(y, pass_filter("lp", 5200, 1), shelf(3200, -5)), 0.415 - hit, 0.20).add(felt(0, 0.032, 0.14), 0.415, 0.34)
    # Laid out in 480 ms and played in 360.
    return fades(signal.resample_poly(m.x, 10, 13), 0.003, 0.06)


def dealt(i):
    """One card gliding to a stop on the cloth: more slide than slap."""
    y, hit = card([1, 4, 2, 0][i], 0.034, 0.10, 0.020)
    y = through(y, pass_filter("hp", 180), pass_filter("lp", [5600, 5000, 6000, 4800][i], 1), shelf(3000, -5))
    y[: int((hit - 0.004) * SR)] *= 0.27
    m = Mix(0.22).add(swish(0.062, 0.8, 90 + i, 1000, 4600), 0, 0.05).add(y, 0.055 - hit, 0.4)
    return m.add(felt(i, 0.026, 0.11), 0.054, 0.30).x


def fanned():
    """The hand spread open and held."""
    x = recording("cardFan1", 0.165, 0.56)
    t = np.arange(len(x)) / SR / (len(x) / SR)
    m = Mix(0.56).add(through(x, pass_filter("hp", 220), pass_filter("lp", 5600, 1), shelf(3400, -5)) * np.sin(np.pi * t) ** 2.4, 0, 0.42)
    return fades(m.add(swish(0.42, 0.55, 23, 800, 4200), 0, 0.10).add(felt(1, 0.04, 0.16), 0.33, 0.26).x, 0.004, 0.08)


def exchange():
    m = Mix(0.72)
    for t, which, gain in ((0, 4, 0.85), (0.17, 1, 1.0)):
        y, hit = card(which, 0.03, 0.13, 0.03)
        m.add(swish(0.33, 0.8, 30 + which, 1300, 6000), t, 0.16 * gain).add(y, t + 0.30 - hit, 0.55 * gain).add(felt(which, 0.025, 0.1), t + 0.30, 0.16)
    return m.x


def turn():
    m = Mix(0.72).add(octave("A4", 0.55, 0.16, 0.6, 0.12), 0, 0.8).add(octave("C5", 0.75, 0.34, 0.5, 0.14), 0.115)
    return fades(room(m.add(chime("C6", 0.14, 0.2), 0.115).x, 0.48)[: int(0.70 * SR)], 0.0001, 0.28)


def clock_running_out():
    m = Mix(2.64)
    wood = hits(STRUCK + "Woodblock/wood_click_pp_*")
    for i, t in enumerate([0, 0.5, 1.0, 1.5, 1.75, 2.0, 2.25, 2.5]):
        bar = instrument("marimba").note(midi("F5" if i % 2 == 0 else "C5"), 1, layer=0, sec=0.09, release=0.05).mean(1)
        gain = 0.62 + 0.38 * i / 7
        m.add(through(dying(wood[i % 3], 0.02, 0.09), pass_filter("lp", 5000)), t, 0.55 * gain).add(bar, t, 0.7 * gain)
    return m.x


def round_won():
    m = Mix(1.5)
    for note, t, level, sec in (("C5", 0, 0.6, 0.55), ("F5", 0.105, 0.68, 0.55), ("A5", 0.21, 0.78, 0.55), ("C6", 0.33, 0.95, 1.0)):
        m.add(tone(note, level, sec), t)
    m.add(low("F3", 0.55, 0.9), 0).add(low("F3", 0.5, 0.9), 0.33).add(chord(("A4", "C5", "E5"), 0.32, 0.7), 0.33)
    return fades(room(m.add(chime("F6", 0.22, 0.8), 0.45).x)[: int(1.24 * SR)], 0.0001, 0.45)


def round_lost():
    m = Mix(1.15)
    for note, t, level, sec in (("A4", 0, 0.62, 0.35), ("G4", 0.115, 0.56, 0.35), ("D4", 0.235, 0.62, 0.6)):
        m.add(octave(note, level, sec), t)
    return fades(through(room(m.add(low("D3", 0.42, 0.6), 0.235).x)[: int(0.87 * SR)], shelf(2500, -4)), 0.0001, 0.35)


def round_neutral():
    return fades(Mix(0.36).add(octave("G4", 0.6, 0.2)).add(octave("F4", 0.6, 0.2), 0.105).x, 0.0001, 0.14)


def match_lost():
    m = Mix(1.6)
    for note, t, level, sec in (("C5", 0, 0.62, 0.4), ("A4", 0.17, 0.58, 0.4), ("G4", 0.34, 0.56, 0.4), ("D4", 0.53, 0.64, 0.75)):
        m.add(octave(note, level, sec), t)
    m.add(low("D3", 0.45, 0.9), 0.53).add(chord(("F3", "A3", "C4"), 0.36, 0.6), 0.53)
    return fades(through(room(m.x)[: int(1.25 * SR)], shelf(2500, -4)), 0.0001, 0.4)


PAT = 0.455


def trick_start():
    """The pile gathered, carried off the cloth and put down before its winner."""
    x = recording("cardFan1", 0.165, 0.60)
    m = Mix(0.60).add(through(x, pass_filter("hp", 250), shelf(4500, 2)) * np.minimum(1, np.arange(len(x)) / SR / 0.24) ** 1.5, 0.03, 0.42)
    y, hit = card(1, 0.012, 0.1, 0.02)
    return m.add(swish(0.56, 0.66, 21, 900, 5200), 0, 0.34).add(felt(0, 0.03, 0.12), PAT, 0.42).add(through(y, shelf(4000, -5)), PAT - hit, 0.22).x


def trick_win():
    return room(Mix(0.42).add(octave("F4", 0.5, 0.2)).add(octave("C5", 0.7, 0.24, 0.7), 0.075).x, 0.22, 0.12)[: int(0.40 * SR)]


def reject():
    m = Mix(0.24)
    for t, note, level in ((0, "A3", 0.8), (0.078, "F3", 1.0)):
        bar = instrument("marimba").note(midi(note), 1, layer=1, sec=0.09, release=0.05).mean(1)
        m.add(dying(bar, 0.035), t, level).add(felt(0, 0.015, 0.08), t, 0.35 * level)
    return m.x


def seat_fill():
    """A chip laid down, on a note."""
    chip = through(recording("chipLay3", 0.082, 0.24), shelf(5000, 3))
    return Mix(0.32).add(chip, 0, 0.5).add(dying(octave("F4", 0.5, 0.16), 0.09, 0.26), 0.012, 0.62).x


def room_full():
    m = Mix(0.62).add(tone("C5", 0.7, 0.2)).add(tone("F5", 0.85, 0.3), 0.075).add(chime("F6", 0.12, 0.25), 0.075)
    return fades(room(m.x, 0.3, 0.14)[: int(0.29 * SR)], 0.0001, 0.16)


def reconnected():
    m = Mix(0.95).add(octave("F4", 0.5, 0.35, 0.9, 0.12)).add(octave("C5", 0.56, 0.35, 0.7, 0.13), 0.10).add(octave("F5", 0.6, 0.5, 0.4, 0.16), 0.20)
    return fades(room(m.add(chime("A5", 0.12, 0.4), 0.28).x, 0.48)[: int(0.72 * SR)], 0.0001, 0.32)


SMALL_SPEAKER = pass_filter("hp", 450, 3, MP3_RATE)


def on_a_phone(x):
    x = signal.sosfilt(SMALL_SPEAKER, x)
    n = MP3_RATE // 20
    return 20 * np.log10(np.sqrt(np.convolve(x * x, np.ones(n) / n)).max() + 1e-9)


def held(x):
    """A knee under the ceiling: a slap is held there, never flattened."""
    a, k = np.abs(x), 0.72 * CEILING
    return np.where(a <= k, x, np.sign(x) * (k + (CEILING - k) * np.tanh((a - k) / (CEILING - k))))


def finish(x, loudness, phone, first):
    x = through(signal.resample_poly(x, 147, 160), pass_filter("hp", 35, 2, MP3_RATE))
    peak = np.abs(x).max()
    x = x[max(0, int(np.argmax(np.abs(x) >= peak * first)) - int(0.0015 * MP3_RATE)) :]
    audible = envelope(x, MP3_RATE, 0.01) > peak * 10 ** (-55 / 20)
    x = x[: len(x) - int(np.argmax(audible[::-1])) + int(0.03 * MP3_RATE)].copy()
    n = min(len(x), int(0.06 * MP3_RATE))
    x[-n:] *= np.linspace(1, 0, n)
    for _ in range(6):
        x = held(x * 10 ** ((loudness - lufs(x, MP3_RATE)) / 20))
    for _ in range(12):
        short = phone - on_a_phone(x)
        if short <= 0.02:
            break
        x = held(through(x, shelf(620, min(short * 0.55, 1.2), rate=MP3_RATE)) * 10 ** (min(short * 0.45, 1.0) / 20))
    return x


def encode(x, path):
    """Cut until the decoded file is heard within 1.6 ms of its start: an encoder smears a quiet opening."""
    lame = ["-map_metadata", "-1", "-c:a", "libmp3lame", "-b:a", "96k", "-ac", "1", "-id3v2_version", "0", "-write_id3v1", "0", "-bitexact"]
    for _ in range(4):
        with tempfile.NamedTemporaryFile(suffix=".wav") as wav:
            sf.write(wav.name, x, MP3_RATE, subtype="PCM_24")
            subprocess.run(["ffmpeg", "-y", "-v", "error", "-i", wav.name, *lame, path], check=True)
        heard = np.abs(load(path, MP3_RATE))
        onset = int(np.argmax(heard >= heard.max() * 0.01)) / MP3_RATE
        if onset <= 0.0016:
            return
        x = x[int((onset - 0.0008) * MP3_RATE) :].copy()
        x[:24] *= np.linspace(0, 1, 24)


def main(only):
    for name, (loudness, phone) in LEVELS.items():
        if only and name not in only:
            continue
        make = globals()[name if name != "pass" else "pass_"]
        for i in range(TAKES.get(name, 1)):
            x = make(i) if name in TAKES else make()
            encode(finish(x, loudness, phone, 0.004 if name == "trick_start" else 0.0105), OUT / (name + (f"_{i + 1}" if i else "") + ".mp3"))


if __name__ == "__main__":
    main(sys.argv[1:])
