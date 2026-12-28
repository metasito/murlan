import numpy as np
from scipy import signal

from sources import SR


def pass_filter(kind, f, order=2, rate=SR):
    return signal.butter(order, f, kind, fs=rate, output="sos")


def shelf(f, db, side="high", rate=SR):
    a = 10 ** (db / 40)
    w = 2 * np.pi * f / rate
    al, c, s = np.sin(w) / 1.4, np.cos(w), 1 if side == "low" else -1
    k = 2 * np.sqrt(a) * al
    return signal.tf2sos(
        [a * ((a + 1) - s * (a - 1) * c + k), s * 2 * a * ((a - 1) - s * (a + 1) * c), a * ((a + 1) - s * (a - 1) * c - k)],
        [(a + 1) + s * (a - 1) * c + k, -s * 2 * ((a - 1) + s * (a + 1) * c), (a + 1) + s * (a - 1) * c - k],
    )


def bell(f, db, q=1.0):
    a = 10 ** (db / 40)
    w = 2 * np.pi * f / SR
    al, c = np.sin(w) / (2 * q), np.cos(w)
    return signal.tf2sos([1 + al * a, -2 * c, 1 - al * a], [1 + al / a, -2 * c, 1 - al / a])


def through(x, *filters):
    for f in filters:
        x = signal.sosfilt(f, x, axis=0)
    return x


def lufs(x, rate):
    """ITU-R BS.1770-4, gated; a sound shorter than one 400 ms block is one block."""
    k = np.tan(np.pi * 1681.974450955533 / rate)
    q, vh = 0.7071752369554196, 10 ** (3.999843853973347 / 20)
    vb, a0 = vh**0.4996667741545416, 1 + k / q + k * k
    y = signal.lfilter(
        [(vh + vb * k / q + k * k) / a0, 2 * (k * k - vh) / a0, (vh - vb * k / q + k * k) / a0],
        [1, 2 * (k * k - 1) / a0, (1 - k / q + k * k) / a0],
        x,
        axis=0,
    )
    k, q = np.tan(np.pi * 38.13547087602444 / rate), 0.5003270373238773
    a0 = 1 + k / q + k * k
    y = signal.lfilter([1, -2, 1], [1, 2 * (k * k - 1) / a0, (1 - k / q + k * k) / a0], y, axis=0)
    y = y[:, None] if y.ndim == 1 else y
    block, hop = min(len(y), round(0.4 * rate)), round(0.1 * rate)
    power = np.array([np.sum(np.mean(y[s : s + block] ** 2, axis=0)) for s in range(0, len(y) - block + 1, hop)])
    level = lambda p: -0.691 + 10 * np.log10(np.maximum(p, 1e-20))
    power = power[level(power) > -70]
    return float(level(np.mean(power[level(power) > level(np.mean(power)) - 10])))
