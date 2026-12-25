"""Turns the renders of crowned.py into the app's pictures: each with the shadow it throws on its card.

    python finish.py RAW_DIR OUT_DIR
"""
import os
import sys

from PIL import Image, ImageFilter

#: As wide as the largest hand card's picture, a tablet's, is drawn at three pixels to the point.
SIZE = (372, 596)
QUALITY, ALPHA_QUALITY = 74, 60
#: In shares of the picture's width: to the right, down, how soft and how dark. The lamp stands above and a little to the left.
SHADOW = dict(right=.012, down=.036, soft=.024, dark=.36)


def finished(raw):
    w, h = raw.size
    fall = Image.new("L", raw.size)
    fall.paste(raw.getchannel("A"), (round(SHADOW["right"] * w), round(SHADOW["down"] * w)))
    fall = fall.filter(ImageFilter.GaussianBlur(SHADOW["soft"] * w)).point(lambda v: round(v * SHADOW["dark"]))
    # Out before the frame's foot: a card's picture has no edge.
    foot = Image.new("L", (1, h), 255)
    for i in range(round(.04 * h)):
        foot.putpixel((0, h - 1 - i), round(255 * i / (.04 * h)))
    out = Image.new("RGBA", raw.size)
    out.putalpha(Image.composite(fall, Image.new("L", raw.size), foot.resize(raw.size)))
    out.alpha_composite(raw)
    return out.resize(SIZE, Image.LANCZOS)


if __name__ == "__main__":
    raws, out = sys.argv[1:3]
    os.makedirs(out, exist_ok=True)
    for f in sorted(os.listdir(raws)):
        if f.endswith(".png"):
            name = os.path.join(out, f[:-4] + ".webp")
            finished(Image.open(os.path.join(raws, f)).convert("RGBA")).save(name, quality=QUALITY, alpha_quality=ALPHA_QUALITY, method=6)
            print(os.path.basename(name), os.path.getsize(name))
