"""finish.py <renders> <out> [cloth...]: the sharp copies of every table's picture out of its two renders (cloth.py): the
cloth's colour set, the rim made steel whatever cloth lies beside it, the threads laid in, and each copy at its own size.

Every measure is in the picture's own units, 1000 by 880 (`TABLE_ART` in components/table/clothRect.ts)."""
import sys

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

RAW = {"rosso": "rosso", "blu": "blu2", "bordeaux": "bordeaux2", "verde": "verde2", "petrolio": "petrolio", "notte": "notte"}
# Saturation and value the middle of the cloth is brought to, in percent; the others keep the render's.
TONE = {"bordeaux": (83, 66), "rosso": (89, 67), "blu": (84, 78), "petrolio": (85, 46)}
MIDDLE = (260, 165, 740, 440)
LUMA = np.array([0.2126, 0.7152, 0.0722], "f4")
TABLE = {"px": 4, "x": 60, "y": 20, "w": 880, "h": 600}
HEAD = {"px": 8, "x": 280, "y": 88, "w": 440, "h": 352}
#: Begins at the whole picture's top edge, over the table's render: a phone held upright sees that far, the room there one colour.
TALL = {"x": 280, "y": 0, "w": 440, "h": 880}
#: How far past the table's foot the light on the cloth still falls, in its pixels: as in the whole picture.
FALLS_FOR = 57 * 4
#: Where the render of the head begins; the strip above it is taken from the table's.
HEAD_FROM = 100
THREAD = {"long": 1.9, "thick": 0.32, "nap": 0.3, "strength": 0.019}

lin = lambda x: np.where(x <= 0.04045, x / 12.92, ((np.maximum(x, 0) + 0.055) / 1.055) ** 2.4)
srgb = lambda x: np.where(x <= 0.0031308, x * 12.92, 1.055 * np.maximum(x, 0) ** (1 / 2.4) - 0.055)


def rounded(piece, box, r, blur):
    px = piece["px"]
    m = Image.new("L", (piece["w"] * px, piece["h"] * px), 0)
    x0, y0, x1, y1 = [(v - o) * px for v, o in zip(box, (piece["x"], piece["y"]) * 2)]
    ImageDraw.Draw(m).rounded_rectangle([x0, y0, x1, y1], r * px, fill=255)
    return np.asarray(m.filter(ImageFilter.GaussianBlur(max(blur * px, 0.7))), "f4")[..., None] / 255


def blurred(a, sx, sy):
    for axis, s in ((1, sx), (0, sy)):
        n = int(3 * s + 1)
        k = np.exp(-0.5 * (np.arange(-n, n + 1) / s) ** 2)
        size = a.shape[axis]
        f = np.fft.rfft(k / k.sum(), size + 2 * n)
        shape = [1, 1]
        shape[axis] = f.size
        a = np.take(np.fft.irfft(np.fft.rfft(a, size + 2 * n, axis) * f.reshape(shape), size + 2 * n, axis), range(n, n + size), axis)
    return a


def threads(h, w, px):
    """Short threads across and down with a nap on them: woven, and with no period that a smaller drawing could beat against."""
    rng = np.random.default_rng(7)
    unit = lambda a: a / a.std()
    lay = lambda sx, sy: unit(blurred(rng.normal(0, 1, (h, w)).astype("f4"), sx * px, sy * px))
    return unit(lay(THREAD["long"], THREAD["thick"]) + lay(THREAD["thick"], THREAD["long"]) + 0.8 * lay(THREAD["nap"], THREAD["nap"])).astype("f4")


def measures(a):
    px = TABLE["px"]
    x0, y0, x1, y1 = [round((v - o) * px) for v, o in zip(MIDDLE, (TABLE["x"], TABLE["y"]) * 2)]
    mid = a[y0:y1, x0:x1]
    v = mid.max(-1)
    return np.median(np.where(v > 0, (v - mid.min(-1)) / np.maximum(v, 1e-6), 0)), np.median(v), np.median(mid.reshape(-1, 3), 0)


def finished(cloth, raw, piece, seen):
    a = raw
    ms, mv, own_colour = seen
    if cloth in TONE:
        ts, tv = [t / 100 for t in TONE[cloth]]
        m = rounded(piece, (226.5, 142.5, 773, 1200), 88, 0.6)
        v = a.max(-1)
        sat = np.where(v > 0, (v - a.min(-1)) / np.maximum(v, 1e-6), 0)
        v2 = v * tv / mv
        v2 = np.where(v2 > tv, tv + (v2 - tv) * 0.75, v2)
        s2 = 1 - (1 - sat) * (1 - ts) / (1 - ms)
        hue = (a - (v * (1 - sat))[..., None]) / np.maximum((v * sat)[..., None], 1e-6)
        a = a * (1 - m) + (hue * (v2 * s2)[..., None] + (v2 * (1 - s2))[..., None]).clip(0, 1) * m
    if cloth == "rosso":
        m = 1 - rounded(piece, (210, 126, 790, 1300), 104, 1.5)
        v = a.max(-1)
        s = 1 - (1 - (v - a.min(-1)) / np.maximum(v, 1e-6)) * 0.24
        o = lin(np.stack([v, v * (1 - s * (1 - 8 / 60)), v * (1 - s)], -1))
        o *= ((lin(a) @ LUMA) / np.maximum(o @ LUMA, 1e-9))[..., None]
        a = a * (1 - m) + srgb(o).clip(0, 1) * m
    ring = rounded(piece, (211, 127, 789, 1300), 103, 0.3) - rounded(piece, (238, 154, 762, 1300), 76.5, 1)
    y = (raw @ LUMA)[..., None]
    ch = raw - raw.min(-1, keepdims=True)
    cc = own_colour - own_colour.min()
    own = (ch @ cc) / np.maximum(np.linalg.norm(ch, axis=-1) * np.linalg.norm(cc), 1e-6)
    sat = ch.max(-1) / np.maximum(raw.max(-1), 1e-6)
    of_cloth = (np.clip((own - 0.80) / 0.15, 0, 1) * np.clip((sat - 0.35) / 0.2, 0, 1))[..., None]
    steel = y * (1 + np.clip(1 - y / 0.35, 0, 1) * np.array([-0.05, -0.02, 0.16]))
    k = ring * (1 - of_cloth)
    a = a * (1 - k) + steel * k
    h, w = a.shape[:2]
    return (a * (1 + THREAD["strength"] * threads(h, w, piece["px"])[..., None] * (1 - k))).astype("f4")


def write(a, path, size, quality):
    n = np.random.default_rng(5).uniform(-0.5, 0.5, a.shape[:2] + (1,))
    im = Image.fromarray((a * 255 + n).round().clip(0, 255).astype("uint8"))
    if im.size != size:
        im = im.resize(size, Image.LANCZOS)
    im.save(path, quality=quality, method=6, use_sharp_yuv=True)


def grown(a, to):
    """The cloth runs on past the render's foot: its last hand's breadth turned over again and again, so no seam shows, in a
    light that goes on falling as it did there and comes to rest."""
    piece = a[-160:]
    at = np.arange(len(piece))
    fall, rest = np.polyfit(at, piece.mean(1), 1)
    light = lambda rows: (rows[:, None] * fall + rest)[:, None]
    threads_only = piece / light(at)
    rows = []
    while sum(len(r) for r in rows) < to - len(a):
        threads_only = threads_only[::-1]
        rows.append(threads_only)
    past = np.arange(1, to - len(a) + 1)
    return np.concatenate([a, np.concatenate(rows)[: len(past)] * light(at[-1] + FALLS_FOR * (1 - np.exp(-past / FALLS_FOR)))]).astype("f4")


def tall(table):
    """The middle of the table from over its rail to past its foot, for a window that stands upright."""
    px = TABLE["px"]
    column = table[:, (TALL["x"] - TABLE["x"]) * px : (TALL["x"] + TALL["w"] - TABLE["x"]) * px]
    over = column[: (TABLE["y"] - TALL["y"]) * px][::-1]
    return grown(np.concatenate([over, column]), TALL["h"] * px)


def pieces(src, out):
    """The thrown suits (pieces.py), and under them in white what is coloured as it is drawn: a puff, and a length of the
    rim's steel with light on both its edges, soft at its ends so that the next one runs on out of it."""
    cell = 96
    suits = Image.open(f"{src}/pieces.png").convert("RGBA")
    sheet = Image.new("RGBA", (suits.width, suits.height + cell))
    sheet.paste(suits, (0, 0))
    y, x = np.mgrid[0:cell, 0:cell] - (cell - 1) / 2
    away = np.hypot(x, y) / 46
    puff = np.interp(away, [0, 0.5, 1], [1, 0.45, 0])
    y, x = np.mgrid[0:cell, 0 : 2 * cell] - np.array([(cell - 1) / 2, cell - 0.5])[:, None, None]
    line = lambda at, thick: np.exp(-(((y - at) / thick) ** 2))
    glint = np.clip(0.95 * line(-9, 3.2) + 0.7 * line(8, 2.6) + 0.3 * line(0, 13), 0, 1) * np.cos(np.clip(np.abs(x) / cell, 0, 1) * np.pi / 2) ** 2
    row = np.concatenate([puff, glint], 1)
    white = np.full((*row.shape, 4), 255, "u1")
    white[..., 3] = np.round(row * 255)
    sheet.paste(Image.fromarray(white, "RGBA"), (0, suits.height))
    sheet.save(f"{out}/pieces.webp", quality=88, alpha_quality=90, method=6)


if __name__ == "__main__":
    if sys.argv[1] == "pieces":
        pieces(*sys.argv[2:4])
        sys.exit()
    src, out = sys.argv[1:3]
    read = lambda c, of: np.asarray(Image.open(f"{src}/cloth_{RAW[c]}_{of}.png").convert("RGB"), "f4") / 255
    for cloth in sys.argv[3:] or RAW:
        raw = read(cloth, "table")
        seen = measures(raw)
        table = finished(cloth, raw, TABLE, seen)
        write(table, f"{out}/table_large_{cloth}.webp", (3520, 2400), 88)
        write(table, f"{out}/table_{cloth}.webp", (2640, 1800), 86)
        px = TABLE["px"]
        write(tall(table), f"{out}/tall_{cloth}.webp", (TALL["w"] * px, TALL["h"] * px), 86)
        above = raw[(HEAD["y"] - 20) * px : (HEAD_FROM - 20) * px, (280 - 60) * px : (720 - 60) * px].repeat(2, 0).repeat(2, 1)
        head = finished(cloth, np.concatenate([above, read(cloth, "head")]), HEAD, seen)
        write(head, f"{out}/head_large_{cloth}.webp", (3520, 2816), 86)
        write(head, f"{out}/head_{cloth}.webp", (2640, 2112), 84)
        print(cloth, flush=True)
