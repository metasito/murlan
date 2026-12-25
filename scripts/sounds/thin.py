"""A 16-bit master whose lowest bits are zero, block by block, for FLAC to leave out: what is lost lies under the music's own spectrum."""

import numpy as np

BLOCK = 2000
TAPS = 32
FOLLOW = 0.6
TOP = 4.0


def thin(x, sr, depth):
    """x: (n, 2) in -1..1, a loop of whole blocks. depth: dB between the music and what the rounding adds, averaged over 100 Hz to 13 kHz."""
    n = len(x) // BLOCK
    assert n * BLOCK == len(x)
    x = x * 32768
    size = 2 * BLOCK
    ring = np.concatenate([x[-BLOCK // 2 :], x, x[: BLOCK // 2]])
    seen = np.stack([ring[i * BLOCK : i * BLOCK + size] for i in range(n)]) * np.hanning(size)[None, :, None]
    power = (np.abs(np.fft.rfft(seen, axis=1)) ** 2).mean(2) / (size * 0.375) + 1e-3
    f = np.fft.rfftfreq(size, 1 / sr)
    lifter = np.zeros(size)
    lifter[:TAPS] = lifter[-TAPS + 1 :] = 1
    smooth = np.fft.rfft(np.fft.irfft(np.log(power), axis=1) * lifter, axis=1).real
    unheard = TOP * np.clip((f - 13000) / 3000, 0, 1)
    cep = np.fft.irfft((FOLLOW * smooth + unheard) / 2, axis=1)
    cep[:, 1 : size // 2] *= 2
    cep[:, 0] = cep[:, size // 2 :] = 0
    H = np.exp(np.fft.rfft(cep, axis=1))
    h = np.fft.irfft(H, axis=1)[:, 1:TAPS]
    weight = ((f > 100) & (f < 13000)) / np.maximum(f, 500)
    margin = ((smooth - 2 * np.log(np.abs(H))) * weight).sum(1) / weight.sum() * 10 / np.log(10)
    # An attack must not spread its rounding over the quiet before it, so the step follows the quietest tenth of the block.
    parts = (x.reshape(n, 10, BLOCK // 10, 2) ** 2).mean((2, 3)) + 1e-3
    margin += np.minimum(0, 10 * np.log10(parts.min(1) / parts.mean(1)) + 6)
    bits = np.clip(np.floor((margin - depth + 10.8) / 6.02), 0, 9)
    step = 2.0 ** bits[:, None]
    v = x.reshape(n, BLOCK, 2)
    y = np.empty_like(v)
    past = np.zeros((n, TAPS - 1, 2))
    for i in range(BLOCK):
        want = v[:, i] + np.einsum("nt,ntc->nc", h, past)
        y[:, i] = np.clip(np.round(want / step) * step, -32768, 32768 - step)
        past[:, 1:] = past[:, :-1].copy()
        past[:, 0] = np.clip(y[:, i] - want, -step, step)
    return y.reshape(-1, 2).astype(np.int16)
