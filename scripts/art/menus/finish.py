"""finish.py <part> <renders> <assets/images>: the pictures as the app ships them, out of the renders of the scenes beside this
file. Parts, in the README's order: players lit panes cards depth shadow suits words medals reactions insides walls opening logo."""
import json
import os
import re
import sys

import numpy as np
from PIL import Image, ImageChops, ImageDraw, ImageFilter

HERE = os.path.dirname(os.path.abspath(__file__))
LUMA = np.array([0.30, 0.45, 0.25], np.float32)
MODES = {"online": "online", "friends": "friends", "bots": "bots", "pass": "passAndPlay"}
# The hat's band in its drawing: how wide, and its middle.
BAND, BAND_AT = 441, (476, 517)
HATS = ("crown", "horns", "nightcap", "cone", "topper")

# Shadow to light, in even steps: the inside of each card at the menu, and of the room behind it.
PANES = {
    "online": "#010733 #030942 #040D53 #051166 #06157B #07188C #091CA0 #0A1EB0 #0C22AC #0F26B1 #112DC2 "
    "#1332D5 #1438D8 #183FE0 #1E47F2 #1E50FE #2057FE #235FFF #2767FF #2B71FF #2D77FE",
    "friends": "#2D0017 #3C011E #4F0127 #5E022F #700338 #810441 #900549 #9D0650 #AA0A57 #A90E56 #B9125C "
    "#CC1464 #CD1C68 #CF2572 #F02E82 #FB348B #FB3F90 #FC5098 #FD5EA0 #FE6DA8 #FF7BAF",
    "bots": "#280300 #370500 #580900 #670B00 #690B00 #7A0F01 #861001 #841001 #911101 #9D1402 #A81702 "
    "#B11B03 #BA1F05 #D72F0C #DE3808 #E7420F #F74E15 #F85516 #FA621A #FB6F1F #FE872A",
    "pass": "#011F1E #002A28 #003533 #00413E #004D4A #005854 #00635F #006E69 #007A73 #00867D #009288 "
    "#009B8D #07A294 #05AF9B #10B0A0 #15C9B7 #25D1BF #37DAC7 #4AE3CE #5EECD7 #6DF4DE",
}
ROOMS = {
    "online": "#030A36 #08207E #1538CC #2350EE",
    "friends": "#22000F #6A0631 #B31353 #D4215F",
    "bots": "#1E0200 #5E0B01 #A51C04 #C62A07",
    "pass": "#001A15 #05483D #0A7261 #0E8872",
}
FOILS = {
    "online": "#FFFFFF #8FD0FF #B9A8FF",
    "friends": "#FFFFFF #FFB0D4 #D7B0FF",
    "bots": "#FFFFFF #FFC48A #FF9DA0",
    "pass": "#FFFFFF #A6FFE9 #A8E2FF",
}


def rgb(colours):
    return np.array([[int(c[i : i + 2], 16) for i in (1, 3, 5)] for c in colours.split()], np.float32)


def raw(name, mode="RGBA"):
    return Image.open(os.path.join(RAW, name + ".png")).convert(mode)


def keep(im, name, quality, **how):
    path = os.path.join(IMAGES, name + ".webp")
    os.makedirs(os.path.dirname(path), exist_ok=True)
    im.save(path, quality=quality, method=6, **how)
    print(name, *im.size, f"{os.path.getsize(path) / 1024:.0f} KB", flush=True)


def seen(im, over=6):
    return im.getchannel("A").point(lambda v: 255 if v > over else 0).getbbox()


def picture(a):
    return Image.fromarray(np.asarray(a).round().clip(0, 255).astype("uint8"))


def light(im, size, eye, reach, dark, high=99.5):
    """How lit each point is, from 0 to 1, falling off away from `eye`."""
    lit = (np.asarray(im, np.float32) / 255 * LUMA).sum(-1)
    low, top = np.percentile(lit, [1, high])
    lit = Image.fromarray(np.clip((lit - low) / (top - low), 0, 1)).resize(size, Image.BICUBIC)
    x, y = np.meshgrid(np.arange(size[0], dtype=np.float32) / size[0], np.arange(size[1], dtype=np.float32) / size[1])
    return np.clip(lit, 0, 1) * np.clip(1.08 - dark * np.hypot((x - eye[0]) / reach[0], (y - eye[1]) / reach[1]) ** 1.6, 0, 1)


def tinted(lit, stops, at=None):
    at = np.linspace(0, 1, len(stops)) if at is None else at
    return np.stack([np.interp(lit, at, stops[:, i]) for i in range(3)], -1).astype(np.float32)


def grained(o, amount, grain):
    """A film's grain, finest where the wall is dark, and half a step of noise so that no slow shade falls into bands."""
    lum = (o @ np.array([0.2126, 0.7152, 0.0722], np.float32))[..., None].clip(0) / 255
    o = o + 255 * amount * grain[..., None] * (0.25 + 1.1 * np.sqrt(lum)) * o / np.maximum(o.max(-1, keepdims=True), 10)
    return o + np.random.default_rng(5).random((*o.shape[:2], 1), np.float32) - 0.5


def grain(w, h):
    g = np.random.default_rng(3).normal(0, 1, (h, w)).astype(np.float32)
    g = g + sum(np.roll(g, (i, j), (0, 1)) for i in (-1, 0, 1) for j in (-1, 0, 1)) / 3
    return g / g.std()


SEAT = {"bot_crown": "bust_right", "bot_horns": "bust_top", "bot_nightcap": "bust_left"}


def bust(im, name):
    """At a seat the figure rises out of its disc: whole above the disc's middle, cut by its rim below."""
    z = 2
    a = Image.new("RGBA", (300 * z, 348 * z))
    a.paste(im.resize((round(237.3 * z), round(237.3 * z * 1.7 / 1.3)), Image.LANCZOS), (31 * z, 71 * z))
    q = z * 4
    disc = Image.new("L", (300 * q, 348 * q))
    d = ImageDraw.Draw(disc)
    d.rectangle((0, 0, 300 * q, 270 * q), fill=255)
    d.ellipse((54.5 * q, 145 * q, 245.5 * q, 336 * q), fill=255)
    a = np.asarray(a).copy()
    a[..., 3] = np.minimum(a[..., 3], np.asarray(disc.resize((300 * z, 348 * z), Image.LANCZOS)))
    keep(Image.fromarray(a), f"table/large/{name}", 80, alpha_quality=85)
    # From the same cut, not one of its own: the seat must not change as its large copy takes over.
    keep(Image.fromarray(a).resize((300, 348), Image.LANCZOS), f"table/{name}", 76, alpha_quality=85)


def players():
    for name in (f"{who}_{hat}" for who in ("bot", "person") for hat in HATS):
        im = raw(name)
        k = im.width / 1.3
        keep(im.crop([round(v * k) for v in (0.05, 0.04, 1.25, 1.66)]).resize((800, 1080), Image.LANCZOS), f"room/large/{name}", 80, alpha_quality=85)
        bust(im, SEAT.get(name, name))


def medal(px=288):
    """The lamp on a medal: down its dish from the upper left and along the near arc of its rim, its other half left as it was. In
    `Figure`'s MEDAL: a face of 64 across, its rim 2.5 wide and a line round it out to 4."""
    k = 72 / px
    x, y = np.meshgrid((np.arange(px) + 0.5) * k - 36, (np.arange(px) + 0.5) * k - 36)
    r = np.hypot(x, y)
    toward = -(x * 0.8 + y * 0.6) / np.maximum(r, 1e-6)
    inside = np.clip((32 - r) / 0.6, 0, 1)
    dish = 0.48 * np.exp(-(np.hypot(x + 18, y + 13) / 17) ** 2) * inside
    arc = lambda at, wide, strength: strength * np.exp(-(((r - at) / wide) ** 2))
    near = np.clip((toward - 0.05) / 0.95, 0, 1) ** 1.5
    a = np.clip(dish + near * (arc(33.4, 0.9, 1) + arc(35.4, 0.5, 0.7)), 0, 1)
    return np.dstack([np.broadcast_to(np.array([255, 240, 214], np.float32), (px, px, 3)), a * 255])


#: How much brighter than their renders the figures on the move are, in light, and from where on more adds ever less.
LAMP_UP, ROLLS = 1.25, 0.7


def brighter(im):
    a = np.asarray(im, np.float32) / 255
    y = a[..., :3]
    y = LAMP_UP * np.where(y <= 0.04045, y / 12.92, ((y + 0.055) / 1.055) ** 2.4)
    y = np.where(y < ROLLS, y, ROLLS + (1 - ROLLS) * (1 - np.exp((ROLLS - y) / (1 - ROLLS))))
    y = np.where(y <= 0.0031308, y * 12.92, 1.055 * y ** (1 / 2.4) - 0.055)
    return picture(np.dstack([y, a[..., 3]]) * 255)


def lit():
    keep(picture(medal()), "table/lit_medal", 80, alpha_quality=90)
    for name in (f"{who}_{hat}_{side}" for who in ("bot", "person") for hat in HATS for side in ("left", "right")):
        bust(brighter(raw(name)), f"lit_{name}")


def panes():
    """What homecard.cjs builds a card out of: its coloured inside and its foil. Written beside the renders."""
    for mode in MODES:
        lit = light(raw(mode + "_inside", "RGB"), (1248, 1632), (0.5, 0.34), (0.85, 0.8), 0.62)
        noise = np.random.default_rng(1).uniform(-1.2, 1.2, (*lit.shape, 1))
        picture(tinted(lit, rgb(PANES[mode])) + noise).save(os.path.join(RAW, f"pane_{mode}.png"))
        w, h = 720, 1010
        y, x = np.mgrid[0:h, 0:w]
        u = (x * 0.86 + y * 0.5) / w + 0.05 * np.sin(y / h * 5.3 + 1) + 0.03 * np.sin(x / w * 9 + y / h * 3)
        bands = sum(k * np.exp(-(((u - c) / s) ** 2)) for k, c, s in ((1, 0.62, 0.085), (0.75, 0.86, 0.03), (0.4, 0.42, 0.025), (0.55, 1.12, 0.05)))
        one, two = (np.clip((np.sin((u * 3.4 + p) * np.pi) + 1) / 2, 0, 1)[..., None] for p in (0, 0.55))
        a, b, c = rgb(FOILS[mode])
        colour = (a * (1 - one) + b * one) * (1 - 0.5 * two) + c * 0.5 * two
        alpha = np.clip(bands, 0, 1) * np.clip(np.minimum(x, w - x) / (w * 0.12), 0, 1) * 255
        picture(np.dstack([colour, alpha])).resize((w // 2, h // 2), Image.LANCZOS).save(os.path.join(RAW, f"foil_{mode}.png"))


def cards():
    for mode, name in MODES.items():
        for side in ("front", "wait"):
            im = raw(f"card_{mode}_{side}").resize((1210, 1658), Image.LANCZOS)
            keep(im, f"home/large/{side}_{name}", 86, alpha_quality=88, use_sharp_yuv=True)
        thing = raw(mode).resize((1820, 2380), Image.LANCZOS)
        if mode == "bots":
            eyes = Image.new("RGBA", (1300 * 4, 1700 * 4), "#FFF1D600")
            for x in (460, 636):
                ImageDraw.Draw(eyes).rounded_rectangle((x * 4, 974 * 4, (x + 54) * 4, (974 + 112) * 4), 27 * 4, fill="#FFF1D6")
            thing.alpha_composite(eyes.resize(thing.size, Image.LANCZOS))
        # The app places each by these sizes: components/ModeObject.tsx.
        box, size = {
            "online": ((194, 454, 1642, 1784), (950, 872)),
            "friends": ((72, 238, 1748, 2054), (1100, 1192)),
            "bots": ((92, 60, 1748, 2330), (1086, 1490)),
            "pass": ((244, 394, 1544, 1922), (852, 1002)),
        }[mode]
        keep(thing.crop(box).resize(size, Image.LANCZOS), f"home/large/object_{name}", 80, alpha_quality=88)
    # The frame round every portrait is the bots' card with its window cut out and its colour taken down.
    im = raw("card_bots_front")
    k, q = im.width / 1.08, 4
    window = Image.new("L", (im.width * q, im.height * q), 255)
    o, w = 0.04 * k * q, k * q
    ImageDraw.Draw(window).rounded_rectangle((o + 0.044 * w, o + 0.044 * w, o + 0.956 * w, o + 1.356 * w), 0.053 * w, fill=0)
    a = np.asarray(im).astype(np.float32)
    lit = (a[..., :3] * [0.3, 0.5, 0.2]).sum(-1, keepdims=True)
    alpha = np.minimum(a[..., 3], np.asarray(window.resize(im.size, Image.LANCZOS)))
    keep(picture(np.dstack([a[..., :3] * 0.45 + lit * 0.55 * [1, 1, 1.03], alpha])).resize((840, 1152), Image.LANCZOS), "room/large/frame", 84, alpha_quality=88)


def depth():
    im = raw("bots_inside", "RGB")
    k = im.width / 1.3
    im = im.crop([round(v * k) for v in (0.15, 0.15, 1.15, 1.55)]).resize((600, 840), Image.LANCZOS).filter(ImageFilter.GaussianBlur(1.2))
    lit = (np.asarray(im, np.float32) / 255 * LUMA).sum(-1)
    low, top = np.percentile(lit, [1, 99])
    shade = np.clip(1 - np.clip((lit - low) / (top - low), 0, 1), 0, 1) ** 0.8 * 0.86 * 255
    keep(picture(np.dstack([np.zeros((840, 600, 3)), shade])), "room/large/depth", 80, alpha_quality=80)


def shadow():
    k = 4
    w, h = 360 * k, 470 * k
    im = Image.new("L", (w, h))
    ImageDraw.Draw(im).rounded_rectangle((70 * k, 70 * k, w - 70 * k, h - 70 * k), 26 * k, fill=255)
    black = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    black.putalpha(im.filter(ImageFilter.GaussianBlur(24 * k)))
    keep(black, "home/large/shadow", 60, alpha_quality=80)


def suits():
    for name in ("spade", "heart", "club", "diamond"):
        keep(raw("suit_" + name).resize((400, 400), Image.LANCZOS), "room/suit_" + name, 82, alpha_quality=85)
    for name in ("white", "pink"):
        keep(raw("link_" + name).resize((600, 372), Image.LANCZOS), "room/link_" + name, 82, alpha_quality=85)


def words():
    names = [f"{what}_{l}" for what in ("bomb", "royal", "won") for l in ("it", "en", "sq")]
    names += [f"run_{l}{n}" for l in ("it", "en", "sq") for n in range(7, 14)]
    for name in names:
        im = raw(name)
        im = im if name.startswith("run") else im.crop(seen(im))
        tall = 320 if name.startswith("won") else 156 if name[:-1] in ("run_it", "run_en", "run_sq") else 192 if name.startswith("run") else 312
        keep(im.resize((1724 if name == "royal_en" else round(im.width * tall / im.height / 2) * 2, tall), Image.LANCZOS), "table/" + name, 78, alpha_quality=80)


def squared(name, size, to, side):
    im = raw(name)
    ys, xs = np.where(np.asarray(im)[..., 3] > 10)
    n = side(np.ptp(xs), np.ptp(ys))
    x, y = round((xs.min() + xs.max()) / 2 - n / 2), round((ys.min() + ys.max()) / 2 - n / 2)
    keep(im.crop((x, y, x + n, y + n)).resize((size, size), Image.LANCZOS), to, 86, alpha_quality=90)


def medals():
    for name in ("gold", "silver", "bronze", "last2", "last3", "last4"):
        squared(name, 320, "medals/" + name, lambda w, h: int(max(w, h)) + 3)


def reactions():
    names = {"laugh": "laugh", "fire": "fire", "angry": "frustrated", "clap": "applause", "shock": "shock", "joker": "clown", "bomb": "bomb", "crown": "crown"}
    for name, to in names.items():
        squared(name, 224, "reactions/" + to, lambda w, h: round(max(w + 1, h + 1, ((w + 1) * (h + 1)) ** 0.5 * 1.12) * 1.03))


def insides():
    # The app stretches each to the window, so its sides are the widest and the tallest window of its shape.
    shapes = {
        "wide": ((3204, 1529), (0.5, 0.45), (0.8, 1.0)),
        "mid": ((2880, 2065), (0.5, 0.45), (0.9, 0.95)),
        "tall": ((2064, 2880), (0.5, 0.45), (1.0, 0.8)),
    }
    for shape, (size, eye, reach) in shapes.items():
        lit, film = light(raw(shape, "RGB"), size, eye, reach, 0.35), grain(*size)
        for mode, name in MODES.items():
            o = grained(tinted(lit, rgb(ROOMS[mode]), (0, 0.35, 0.8, 1)), 0.012, film)
            keep(picture(o), f"room/large/{name}_{shape}", 80, use_sharp_yuv=True)


def spread(channel, w, h):
    """A blur as wide as the wall: made small, in floats, so that it has no steps."""
    small = np.pad(np.asarray(Image.fromarray(channel).resize((211, 98), Image.BOX)), 40, mode="edge")
    k = np.exp(-0.5 * (np.arange(-30, 31) / 8.75) ** 2)
    for axis in (0, 1):
        small = np.apply_along_axis(lambda v: np.convolve(v, k / k.sum(), "same"), axis, small)
    return np.asarray(Image.fromarray(small[40:-40, 40:-40].astype(np.float32)).resize((w, h), Image.BICUBIC))


#: The part of a wall that home ever shows (`roomBox` in components/HomeBackdrop.tsx): its left, top, right and foot, in shares of the render.
WALL_SEEN = (0.0933, 0.1333, 0.76, 0.8)


def walls():
    for mode, name in MODES.items():
        a = np.asarray(raw("wall_" + mode, "RGB"), np.float32)
        h, w = a.shape[:2]
        x0, y0, x1, y1 = [round(v * of) for v, of in zip(WALL_SEEN, (w, h, w, h))]
        o = np.stack([(0.55 * a[..., i] + 0.45 * spread(a[..., i], w, h))[y0:y1, x0:x1] for i in range(3)], -1)
        for size, folder in (((4096, 1893), "home/large"), ((2880, 1331), "home")):
            sized = np.stack([np.asarray(Image.fromarray(o[..., i]).resize(size, Image.LANCZOS)) for i in range(3)], -1)
            keep(picture(grained(sized, 0.006, grain(*size))), f"{folder}/room_{name}", 86, use_sharp_yuv=True)


def hatted(im, seat, turn):
    """The hat laid on a render: its band as wide as the seat asks, `turn` degrees on top of the drawing's own lean."""
    around = 1100
    base = Image.new("RGBA", (im.width + 2 * around, im.height + 2 * around))
    base.paste(im, (around, around))
    (x0, _, x1, y1), (hx, hy, band) = seat["frame"], seat["hat"]
    k = im.width / (x1 - x0)
    hat, f = Image.open(os.path.join(HERE, "hat.webp")).convert("RGBA"), band * k / BAND
    dx, dy, a = (hat.width / 2 - BAND_AT[0]) * f, (hat.height / 2 - BAND_AT[1]) * f, np.radians(turn)
    at = (around + (hx - x0) * k + dx * np.cos(a) + dy * np.sin(a), around + (y1 - hy) * k - dx * np.sin(a) + dy * np.cos(a))
    hat = hat.resize((round(hat.width * f), round(hat.height * f)), Image.LANCZOS).rotate(turn, Image.BICUBIC, expand=True)
    x, y = round(at[0] - hat.width / 2), round(at[1] - hat.height / 2)
    soft = Image.new("L", base.size)
    soft.paste(hat.getchannel("A"), (x + round(base.width * 0.004), y + round(base.width * 0.010)))
    soft = soft.filter(ImageFilter.GaussianBlur(base.width * 0.008)).point(lambda v: int(v * 0.6))
    shade = Image.new("RGBA", base.size, (8, 4, 6, 255))
    shade.putalpha(ImageChops.multiply(soft, base.getchannel("A")))
    base.alpha_composite(shade)
    base.alpha_composite(hat, (x, y))
    return base.crop(base.getbbox())


def seat_of(name):
    return json.load(open(os.path.join(RAW, name + ".json")))


def logo():
    """The logo and the word without its hat, for public/: give that folder as the last word."""
    im = hatted(raw("logo"), seat_of("logo"), 4)
    keep(im.resize((780, round(780 * im.height / im.width)), Image.LANCZOS), "logo", 100, lossless=True)
    word = raw("plate")
    for k in (6, 7, 8, 9, 10, 11, 12, 1, 2, 3, 4, 5):
        word.alpha_composite(raw(f"letter_{k}"))
    keep(word.crop((124, 92, 1876, 1018)).resize((1000, 529), Image.LANCZOS), "word", 84, alpha_quality=90)


def opening():
    """One sheet of everything the opening moves, two pixels to each unit components/openingArt.ts cuts it by."""
    from scene import SUITS

    source = open(os.path.join(HERE, "../../../components/openingArt.ts")).read()
    cuts = [tuple(int(v) for v in c) for c in re.findall(r"\[(\d+), (\d+), (\d+), (\d+)\](?:, (?:box|w):|,\n|;)", source)]
    w, h = (int(v) for v in re.search(r"SHEET = \{ w: (\d+), h: (\d+) \}", source).groups())
    # In the order that file lists them: the plate, the letters, the first under the hat, the hat, the suits, the glow.
    hat = Image.open(os.path.join(HERE, "hat.webp")).convert("RGBA")
    pieces = [raw("plate"), raw("letter_12"), *(raw(f"letter_{k}") for k in range(1, 12)), raw("letter_0"), hat]
    pieces = [im.crop(im.getbbox()) for im in pieces]
    for i in range(12):
        shape = SUITS[("spade", "heart", "diamond", "club")[i % 4]]
        x0, y0, x1, y1 = shape.bounds
        k = 44 * 8 / (y1 - y0)
        im = Image.new("RGBA", (int((x1 - x0) * k) + 16, 46 * 8))
        points = [((x - x0) * k + 8, 45 * 8 - (y - y0) * k) for x, y in shape.exterior.coords]
        ImageDraw.Draw(im).polygon(points, fill=("#FFC107", "#FFFFFF", "#FF4A32")[i % 3])
        pieces.append(im)
    n = 320
    y, x = np.mgrid[0:n, 0:n]
    r = np.hypot(x - n / 2 + 0.5, y - n / 2 + 0.5) / (n / 2)
    alpha = np.exp(-((r / 0.42) ** 2)) * np.clip((1 - r) * 4, 0, 1) * 255
    pieces.append(picture(np.dstack([np.full((n, n, 3), (255, 244, 214)), alpha])))
    if len(cuts) != len(pieces):
        raise SystemExit(f"components/openingArt.ts cuts {len(cuts)} pieces, there are {len(pieces)}")
    sheet = Image.new("RGBA", (2 * w, 2 * h))
    for im, (x, y, cw, ch) in zip(pieces, cuts):
        sheet.paste(im.resize((2 * cw, 2 * ch), Image.LANCZOS), (2 * x, 2 * y))
    keep(sheet, "home/opening", 50, alpha_quality=20)  # the opening waits for it: at most 110 KB


if __name__ == "__main__":
    if len(sys.argv) != 4:
        raise SystemExit(__doc__)
    part, RAW, IMAGES = sys.argv[1:]
    globals()[part]()
