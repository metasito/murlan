"""The suits as thrown pieces, of the cards' own enamel with its gold wire and of solid gold, each at eight faces of half a turn, on one sheet.

    <python with bpy> pieces.py <renders>
    <python with pillow> finish.py pieces <renders> assets/images/table

A row a suit, in `SUITS`' order (components/table/particles.ts): eight faces in enamel, then the same eight in gold. The
light is one for the whole sheet, so that a piece is lit alike in every cell.
"""
import math, os, sys
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "cards"))
from studio import *
from crowned import enamel_suit, suit_size

KINDS = ["spade", "heart", "club", "diamond"]
FACES, CELL = 8, 96
W, H = 2 * FACES, len(KINDS)


def sun(energy, angle, *turn):
    data = bpy.data.lights.new("sun", "SUN")
    data.energy, data.angle = energy, angle
    o = bpy.data.objects.new("sun", data)
    o.rotation_euler = [math.radians(t) for t in turn]
    link(o)


s = scene(w=W, h=H, z=0, px=W * CELL, samples=int(os.environ.get("SAMPLES", 48)), threads=int(os.environ.get("THREADS", 2)))
s.camera.location.y = -80
s.camera.data.angle = 2 * math.atan(max(W, H) / 2 / 80)
for o in [o for o in bpy.data.objects if o.type == "LIGHT"]:
    bpy.data.objects.remove(o)
sun(3.6, .3, 50, -16, 0)
sun(1.5, .8, 80, 40, 0)
gold = mat("gold", "#FFCF5E", .27, metal=.85, coat=.3)
enamels = {c: mat(c, ENAMEL[c], .26, coat=1) for c in ("red", "black")}
for row, kind in enumerate(KINDS):
    for col in range(2 * FACES):
        suit = gold if col >= FACES else enamels["red" if kind in ("heart", "diamond") else "black"]
        g = group(enamel_suit(dict(gold=gold, suit=suit), kind, suit_size(kind) * .84))
        g.rotation_euler = (math.radians(-18), 0, math.pi * (col % FACES + .5) / FACES)
        g.scale = (1, .75, 1)
        g.location = (col - W / 2 + .5, 0, H / 2 - row - .5)
s.render.filepath = os.path.join(sys.argv[1], "pieces.png")
bpy.ops.render.render(write_still=True)
