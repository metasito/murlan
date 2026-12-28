"""finish.py <renders> <out> [cloth...]: every table's picture and its lamps out of the renders of the one table (cloth.py).

A table is painted in full light: the soft light it stands in, in its own cloth's and floor's colour, the rim in steel, the
threads laid in. What a lamp does not reach is shade over that, one neutral picture for all cloths: shade keeps a cloth's hue,
where light laid over it washes it out. On the rim, which is all but black, the lamp is light.

Every measure is in the picture's own units, 1000 by 880 (`TABLE_ART` in components/table/clothRect.ts)."""
import sys

import numpy as np
from PIL import Image

#: The cloth and the floor of each table where the light is full, which is as bright as a table is ever painted: past `ROLLS` of it more light adds ever less.
FULL = {
    "rosso": ("#C72A17", "#98200C"), "blu": ("#264AE6", "#2A39AE"), "bordeaux": ("#C42350", "#832945"),
    "verde": ("#2A7E55", "#267355"), "petrolio": ("#178A6F", "#266457"), "notte": ("#495C76", "#313C5C"),
}
ROLLS = .88
#: How much of the soft light's fall is kept, on the cloth and on the floor.
FALLS = {"cloth": .5, "floor": .62}
STEEL = np.array([1.12, 1.09, 1.13], "f4")
TABLE = {"px": 4, "x": 60, "y": 0, "w": 880, "h": 640}
#: From where to where of that height cloth.py renders at those pixels.
RENDERED = (20, 620)
#: All a phone held sideways sees, its cutouts beside the table and a bomb shaking it: a little more of the floor than the table's render, and less of its height.
WIDE = {"x": 28, "y": 28, "w": 944, "h": 468}
#: To past the table's foot: a phone held upright sees that far.
TALL = {"x": 280, "y": 0, "w": 440, "h": 880}
#: How far past the table's foot the light on the cloth still falls, in its pixels: as in the whole picture.
FALLS_FOR = 57 * 4
THREAD = {"long": 1.9, "thick": 0.32, "nap": 0.3, "strength": 0.019}
#: The shade where no lamp reaches (`REST_SHADE` in components/table/lampLight.ts), how much light of a lamp lifts most of it and how fast that falls off, and how much deeper its own shadows go.
REST, REACH, LOCAL, DEEPER = .58, .33, 1.2, .1
WHITE = np.array([255, 243, 222], "f4") / 255
#: Pixels to a unit of a lamp's shade.
SHADE_PX = 1
#: How soft every edge of a shade is, in units: no finer than half its pixels can hold, so that it may be drawn over any number of them.
SOFT = 4

lin = lambda x: np.where(x <= 0.04045, x / 12.92, ((np.maximum(x, 0) + 0.055) / 1.055) ** 2.4)
srgb = lambda x: np.where(x <= 0.0031308, x * 12.92, 1.055 * np.maximum(x, 0) ** (1 / 2.4) - 0.055)
rgb = lambda h: np.array([int(h[i : i + 2], 16) for i in (1, 3, 5)], "f4") / 255


def read(piece, light):
    return np.load(f"{SRC}/{piece}_{light}.npy").astype("f4")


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


def steel(ground):
    return srgb(ground.mean(-1))[..., None] * STEEL


def rolled(light):
    left = 1 - ROLLS
    return np.where(light < ROLLS, light, ROLLS + left * (1 - np.exp((ROLLS - light) / left)))


def widened(light):
    """The table's render with the floor about it, out of the whole scene's: bare there, and as bright to a thousandth where the two meet."""
    px = TABLE["px"]
    x0, y0, w, h = WIDE["x"], TABLE["y"], WIDE["w"], TABLE["h"]
    whole = read("light", light)[2 * y0 : 2 * (y0 + h), 2 * x0 : 2 * (x0 + w)]
    out = np.dstack([np.asarray(Image.fromarray(whole[..., i]).resize((w * px, h * px), Image.BICUBIC)) for i in range(3)])
    render = read("table", light)
    left = (TABLE["x"] - x0) * px
    out[(RENDERED[0] - y0) * px : (RENDERED[1] - y0) * px, left : left + render.shape[1]] = render
    return out


def painter(ground, mask, px, over=0, under=0, past=0):
    """A piece of the table in the colours of any cloth, `over` of its pixels on top, `under` at its foot and `past` on each side added to its render."""
    of = {name: mask[..., i : i + 1] for i, name in enumerate(("cloth", "floor", "metal"))}
    y = ground.mean(-1, keepdims=True)
    light = {name: rolled((y / MIDDLE[name]) ** FALLS[name]) for name in FALLS}
    woven = 1 + THREAD["strength"] * np.pad(threads(y.shape[0] - over - under, y.shape[1] - 2 * past, px), ((over, under), (past, past)), mode="symmetric")[..., None]
    rim = steel(ground) * of["metal"]
    return lambda cloth: (sum(rgb(c) * light[n] * of[n] for n, c in zip(FALLS, FULL[cloth])) * woven + rim).astype("f4")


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
    column = table[: RENDERED[1] * px, (TALL["x"] - TABLE["x"]) * px : (TALL["x"] + TALL["w"] - TABLE["x"]) * px]
    return grown(column, TALL["h"] * px)


def shade(lamp, light=None):
    """How dark each place is with this lamp alone lit: 0 where its light is full, `REST` where none comes, more in the shadows it casts inside its own light."""
    y = (read("light", lamp) if light is None else light).mean(-1)
    lit = (1 - np.exp(-2.3 * y / REACH)) ** LOCAL
    lit = lit / lit.max()
    # A shadow is where far less comes than comes round about.
    about = blurred(y, 24, 24)
    cast = np.clip(1 - y / np.maximum(about, 1e-4) * 1.6, 0, 1) * np.clip(about / .06, 0, 1) * read("light", "mask")[..., 0]
    pad = SOFT * 8
    return blurred(np.pad(REST * (1 - lit) + DEEPER * cast, pad, mode="edge"), SOFT * 2, SOFT * 2)[pad:-pad, pad:-pad]


def write_alpha(alpha, colour, path, size):
    a = np.asarray(Image.fromarray(alpha.astype("f4")).resize(size, Image.LANCZOS)) * 255
    out = np.empty((size[1], size[0], 4), "uint8")
    out[..., :3] = np.round(np.asarray(colour) * 255)
    out[..., 3] = np.where(a < 1, 0, a.round().clip(0, 255))
    Image.fromarray(out).save(path, quality=80, method=6)


#: Which ends of each piece of rim run on out of it: its light is let out there.
RUNS_ON = {"left": ("right", "foot"), "top": ("left", "right"), "hand": ("head", "foot")}
LETS_OUT = 60 * 4


#: How much of a lamp the steel gives back, over its render.
GLEAMS = 5


def edge(lamp):
    """The lamp in the steel: what brings the rim's own picture up to it, as light over it."""
    piece = f"rim_{lamp}"
    dark, lit = (steel(read(piece, "ground") + k * read(piece, lamp)) for k in (0, GLEAMS))
    a = np.clip((lit - dark).mean(-1) / np.maximum(1 - dark.mean(-1), .1), 0, 1) * read(piece, "mask")[..., 2]
    y, x = np.mgrid[: a.shape[0], : a.shape[1]]
    to = {"left": x, "right": a.shape[1] - 1 - x, "head": y, "foot": a.shape[0] - 1 - y}
    for end in RUNS_ON[lamp]:
        t = np.clip(to[end] / LETS_OUT, 0, 1)
        a = a * t * t * (3 - 2 * t)
    return a


def glint(w, h):
    """A light running in the steel: a bright heart as wide as the rim's crown, drawn out long both ways."""
    x, y = np.meshgrid(np.linspace(-1, 1, w), np.linspace(-1, 1, h))
    streak = np.exp(-((x / .42) ** 2)) * np.exp(-((y / .10) ** 2))
    bloom = .32 * np.exp(-((x / .5) ** 2)) * np.exp(-((y / .38) ** 2))
    end = np.clip(1 - x * x, 0, 1) * np.clip(1 - y * y, 0, 1)
    return np.clip((streak + bloom) * end, 0, 1)


#: The grains that fly in a cluster, by its share of the cluster's radius: across it, along the edge it leaves, and its own radius.
GRAINS = [(.3, -.72, .1), (-.2, -.24, .085), (.42, .2, .11), (-.12, .74, .09)]


def wisp(x, y):
    """Dust off a cloth: longer along the edge it leaves than it is deep, uneven, and out before the picture ends."""
    rng = np.random.default_rng(11)
    away = np.clip(np.hypot(x / .74, y / .98), 0, 1)
    uneven = sum(s * np.exp(-((x - u) ** 2 + (y - v) ** 2) / (2 * r * r)) for u, v, r, s in zip(rng.uniform(-.5, .5, 26), rng.uniform(-.8, .8, 26), rng.uniform(.12, .3, 26), rng.uniform(.4, 1, 26)))
    return np.cos(away * np.pi / 2) ** 2 * (.45 + .55 * uneven / uneven.max())


def loose(cell):
    """The dust and the grains in white, to be coloured as they are drawn, side by side in cells of `cell` pixels."""
    y, x = (np.mgrid[0:cell, 0:cell] - (cell - 1) / 2) / (cell * 46 / 96)
    soft = lambda at: np.interp(np.hypot(x - at[0], y - at[1]) / at[2], [0, .5, 1], [1, .45, 0])
    white = np.full((cell, 2 * cell, 4), 255, "u1")
    white[..., 3] = np.round(255 * np.hstack([wisp(x, y), 1 - np.prod([1 - soft(at) for at in GRAINS], axis=0)]))
    return Image.fromarray(white, "RGBA")


def dust(out):
    """`loose` on the finished sheet, for the web, and in pictures of their own, for the app."""
    sheet = Image.open(f"{out}/pieces.webp").convert("RGBA")
    sheet.paste(loose(96), (0, sheet.height - 96))
    sheet.save(f"{out}/pieces.webp", quality=93, alpha_quality=95, method=6)
    large = loose(192)
    for i, name in enumerate(("dust", "grains")):
        large.crop((192 * i, 0, 192 * (i + 1), 192)).save(f"{out}/{name}.webp", quality=90, alpha_quality=90, method=6)


def pieces(src, out):
    """The thrown suits (pieces.py), and under them in white, to be coloured as it is drawn, a puff."""
    cell = 96
    suits = Image.open(f"{src}/pieces.png").convert("RGBA")
    sheet = Image.new("RGBA", (suits.width, suits.height + cell))
    sheet.paste(suits, (0, 0))
    sheet.paste(loose(cell), (0, suits.height))
    sheet.save(f"{out}/pieces.webp", quality=88, alpha_quality=90, method=6)


#: `RIM_STROKES` in components/table/rimBand.ts, `RIM_ART` in clothRect.ts and `RIM_BOXES` in rimLights.ts.
STROKES = [(22, .14), (11, .3), (4.5, .95)]
CORNER, ROUND = 102, 95
SPACE = 75
BOXES = {"along": (-SPACE, -13, SPACE, 13), "into": (-6, 22, 48, 177), "round": (-6, -6, 102, 102)}


def rim_lights(out):
    """The lights that lie along the rim, in white: each is full at its own middle and gone at the next one's, and any two together are as even as one."""
    px = 3
    for name, (x0, y0, x1, y1) in BOXES.items():
        y, x = np.mgrid[0 : (y1 - y0) * px, 0 : (x1 - x0) * px]
        x, y = (x + .5) / px + x0, (y + .5) / px + y0
        if name == "along":
            off, far = np.abs(y), np.abs(x) / SPACE
        else:
            straight = y > CORNER
            turn = np.arctan2(CORNER - y, CORNER - x)
            off = np.where(straight, np.abs(x - (CORNER - ROUND)), np.abs(np.hypot(CORNER - x, CORNER - y) - ROUND))
            far = np.abs(turn / (np.pi / 4) - 1) if name == "round" else np.where(straight, (y - CORNER) / SPACE, turn / (np.pi / 4))
        t = np.clip(far, 0, 1)
        dark = np.ones_like(t)
        for wide, share in STROKES:
            c = np.maximum(.6 * share * t * (1 - t), 1e-6)
            dark *= 1 - share * (1 - t) * (1 - np.sqrt(1 - 4 * c)) / (2 * c) * np.clip((wide / 2 - off) * px + .5, 0, 1)
        im = np.full((*dark.shape, 4), 255, "u1")
        im[..., 3] = np.round((1 - dark) * 255)
        Image.fromarray(im, "RGBA").save(f"{out}/rim_{name}.webp", lossless=True, exact=True, method=6)


#: Where the carved sign lies in the picture (`SIGN_BOX` in components/table/tableArt.ts).
SIGN = (376, 148, 624, 380)
CARVED = {"spade": "spades", "heart": "hearts", "club": "clubs", "diamond": "diamonds"}


def signs(src, cut, out):
    """What turns the sign of the finished table into any suit, out of its renders and of `cut`/<suit>/sign_<light>.npy (cloth.py)."""
    x0, y0, x1, y1 = SIGN
    size, here = (x1 - x0, y1 - y0), np.s_[2 * y0 : 2 * y1, 2 * x0 : 2 * x1]
    of = lambda suit, light: np.load(f"{cut}/{suit}/sign_{light}.npy").astype("f4")
    plain = of("none", "ground").mean(-1)
    edge = lambda suit: blurred(of(suit, "ground").mean(-1) / plain, 1, 1) ** FALLS["cloth"]
    y, x = np.mgrid[: 2 * size[1], : 2 * size[0]]
    rim = np.clip(np.minimum.reduce([x, y, x[:, ::-1], y[::-1]]) / 24, 0, 1)
    for suit, name in CARVED.items():
        write_alpha(np.where(edge(suit) < .985, 1 - edge(suit), 0) * rim, (0, 0, 0), f"{out}/{name}_ground.webp", (size[0] * 2, size[1] * 2))
        for lamp in ("left", "top", "hand"):
            light = read("light", lamp)
            spade = shade(lamp)[here]
            light[here] = of(suit, lamp)
            write_alpha(spade + (shade(lamp, light)[here] - spade) * rim, (0, 0, 0), f"{out}/{name}_{lamp}.webp", (round(size[0] * SHADE_PX), round(size[1] * SHADE_PX)))
    px = TABLE["px"]
    up = lambda a: np.asarray(Image.fromarray(a.astype("f4")).resize((size[0] * px, size[1] * px), Image.BICUBIC))
    line = up(edge("spade"))
    over = np.clip(blurred((line < .985).astype("f4"), 1.2 * px, 1.2 * px) * 5, 0, 1)
    clear = 1 - np.clip(over * 4, 0, 1)
    smooth = lambda a: np.dstack([blurred(np.pad(a[..., i], 48, mode="edge"), 16, 16)[48:-48, 48:-48] for i in range(a.shape[-1])])
    for cloth in FULL:
        whole = Image.open(f"{out}/../sharp/table_large_{cloth}.webp").convert("RGB")
        there = np.asarray(whole.crop([(v - TABLE[k]) * px for v, k in zip(SIGN, "xyxy")])).astype("f4")
        # The line is healed with the light about it and the threads of the cloth beside it.
        about = smooth(there * clear[..., None]) / np.maximum(smooth(clear[..., None]), 1e-3)
        woven = np.roll(np.where(clear[..., None] > .99, there / about, 1), 13 * px, axis=1)
        flat = np.where(over[..., None] > 0, about * woven, about.mean((0, 1)))
        im = np.dstack([flat, over * 255]).round().clip(0, 255).astype("uint8")
        im[..., :3][im[..., 3] < 2] = 0
        Image.fromarray(im).resize((size[0] * 2, size[1] * 2), Image.LANCZOS).save(f"{out}/cloth_{cloth}.webp", quality=80, alpha_quality=80, method=6)


if __name__ == "__main__":
    if sys.argv[1] == "signs":
        SRC = sys.argv[2]
        signs(*sys.argv[2:5])
        sys.exit()
    if sys.argv[1] == "pieces":
        pieces(*sys.argv[2:4])
        sys.exit()
    if sys.argv[1] == "rim_lights":
        rim_lights(sys.argv[2])
        sys.exit()
    if sys.argv[1] == "dust":
        dust(sys.argv[2])
        sys.exit()
    SRC, out = sys.argv[1:3]
    full = lambda i: float(np.median(read("light", "ground").mean(-1)[read("light", "mask")[..., i] > .99]))
    MIDDLE = {"cloth": full(0), "floor": full(1)}
    px = TABLE["px"]
    past, top = (TABLE["x"] - WIDE["x"]) * px, (WIDE["y"] - TABLE["y"]) * px
    of = lambda piece: (read(piece, "ground"), read(piece, "mask"))
    copies = [painter(*of("light"), 2), painter(widened("ground"), widened("mask"), px, RENDERED[0] * px, (TABLE["h"] - RENDERED[1]) * px, past), painter(*of("head"), 8)]
    for cloth in sys.argv[3:] or FULL:
        whole, wide, head = (paint(cloth) for paint in copies)
        table = wide[:, past:-past]
        wide = wide[top : top + WIDE["h"] * px]
        write(whole, f"{out}/cloth_{cloth}.webp", (2000, 1760), 80)
        write(table, f"{out}/sharp/table_large_{cloth}.webp", (3520, 2560), 86)
        write(table, f"{out}/sharp/table_mid_{cloth}.webp", (3080, 2240), 88)
        write(table, f"{out}/sharp/table_{cloth}.webp", (2640, 1920), 84)
        write(wide, f"{out}/sharp/wide_mid_{cloth}.webp", (3304, 1638), 88)
        write(wide, f"{out}/sharp/wide_{cloth}.webp", (2832, 1404), 88)
        write(tall(table), f"{out}/sharp/tall_{cloth}.webp", (TALL["w"] * px, TALL["h"] * px), 82)
        write(head, f"{out}/sharp/head_large_{cloth}.webp", (3520, 2816), 83)
        write(head, f"{out}/sharp/head_{cloth}.webp", (2640, 2112), 82)
        print(cloth, flush=True)
    for lamp in ("left", "top", "hand"):
        write_alpha(shade(lamp), (0, 0, 0), f"{out}/lamp_{lamp}.webp", (round(1000 * SHADE_PX), round(880 * SHADE_PX)))
        rim = edge(lamp)
        write_alpha(rim, WHITE, f"{out}/lamp_rim_{lamp}.webp", rim.shape[::-1])
    write_alpha(glint(384, 128), WHITE, f"{out}/lamp_glint.webp", (384, 128))
