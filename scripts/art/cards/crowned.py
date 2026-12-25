"""Renders the pictures of the card faces: a suit in enamel, and what it wears.

    python crowned.py OUT_DIR [NAME ...]      names as in FACES; all of them without one
    SAMPLES=6 PX=200 python crowned.py /tmp/draft king_of_hearts      a draft
"""
import math
import os
import sys

from studio import *

SAMPLES, PX, THREADS = (int(os.environ.get(k, v)) for k, v in (("SAMPLES", 20), ("PX", 600), ("THREADS", 2)))
#: The frame in the studio's units: PICTURE_BOX of components/cardFaceModel.ts in its proportions.
FRAME = dict(w=1.19, h=1.19 * 1.6016, z=-.055)
#: One area for every suit, or a diamond weighs half a club.
WEIGHT = {"spade": .70, "club": .72, "heart": .70, "diamond": .61, "star": .53}
ACE = 1.06


def suit_size(kind):
    return math.sqrt(WEIGHT[kind] / suit_outline(kind, 1).area)


def enamel_suit(M, kind, k):
    """One thick piece of enamel with a gold wire let into its face."""
    deep, outline = .34, suit_outline(kind, k)
    wire = outline.buffer(-.095, quad_segs=16)
    wire = wire.difference(wire.buffer(-.021, quad_segs=16))
    line = solid(wire, .034, .008, M["gold"], step=.004, res=4)
    line.location = (0, -deep / 2 - .002, 0)
    return [fused([solid(outline, deep, .115, M["suit"], res=10)], M["suit"], .009, 14), line]


def crown(M):
    """The king's: closed, tall and of gold, eight points with a ball on each over a cap of the suit's enamel."""
    r, n, tall = .315, 8, .40
    def top(a):
        u = (a * n / (2 * math.pi)) % 1
        return .12 + (tall - .12) * (1 - 2 * min(u, 1 - u)) ** 1.25
    o = [wall(lambda t: r * (1 + .20 * t * t), 0, top, M["gold"], .042), band(r, .012, .085, .036, M["gold"])]
    for i in range(n):
        a = 2 * math.pi * i / n
        o.append(ball(on_ring(r * 1.20, a, tall + .018), .042, M["gold"]))
        o.append(ball(on_ring(r + .032, a, .014), (.030, .030, .030), M["pearl"] if i % 2 else M["suit"]))
    o.append(blob((0, 0, .16), (r * .98, r * .94, .225), M["suit"]))
    return o


def diadem(M):
    """The queen's: open, low and of silver, round leaves that rise to the middle, a pearl on every one."""
    r, step = .325, .56
    lift = lambda a: math.exp(-(a / 1.0) ** 2)
    def top(a):
        a = (a + math.pi) % (2 * math.pi) - math.pi
        return .085 + (.05 + .20 * lift(a)) * math.sqrt(abs(math.cos(math.pi * a / step)))
    o = [wall(lambda t: r * (1 + .16 * t), 0, top, M["silver"], .036), band(r, .008, .056, .026, M["silver"], bev=.01)]
    for i in range(-3, 4):
        a = i * step
        o.append(ball(on_ring(r * 1.16, a, top(a) + .030), .058 - .007 * abs(i), M["pearl"]))
        o.append(ball(on_ring(r * 1.08 + .014, a, .045 + top(a) * .42), (.034 - .005 * abs(i), .02, .046 - .008 * abs(i)), M["suit"]))
    return o


def feathered_cap(M):
    """The jack's: a soft cap of the suit's enamel pulled to one side, an ivory band, one long gold feather."""
    m = M["suit"]
    cap = fused([blob((0, .02, .13), (.345, .325, .165), m), blob((.08, 0, .215), (.34, .30, .165), m, ry=12), blob((.27, 0, .185), (.17, .22, .125), m, ry=30)], m, .0085, 26)
    skin, folds = cap.data, [v.normal.copy() for v in cap.data.vertices]
    for v, out in zip(skin.vertices, folds):
        x, y = v.co.x - .10, v.co.y - .02
        v.co += out * .011 * min(1, math.hypot(x, y) / .16) * math.cos(9 * math.atan2(y, x)) * min(1, max(0, (v.co.z - .07) / .07))
    skin.update()
    o = [cap, ball((.10, 0, .385), (.036, .036, .026), M["gold"]), band(.305, .030, .080, .034, M["ivory"], tilt=-5)]
    spine = lambda t: Vector((-.215 - .17 * math.sin(t * 2.5) + .54 * t * t, -.25 + .10 * t, .06 + .76 * t - .24 * t * t))
    verts, faces, rows, half = [], [], 170, 6
    for i in range(rows + 1):
        t = i / rows
        p, d = spine(t), (spine(min(1, t + .01)) - spine(max(0, t - .01))).normalized()
        across, wide = Vector((d.z, 0, -d.x)), .135 * math.sin(math.pi * min(1, t * .9 + .1)) ** .65
        for k in range(-half, half + 1):
            u = k / half
            barb = 1 - (.16 * max(0, math.sin(t * 23 + (1.2 if k > 0 else 0)))) ** 12
            verts.append(p + across * wide * u * barb + Vector((0, .05 * u * u + .0045 * math.sin(t * 150 - abs(u) * 6), 0)) - d * .10 * abs(u))
    row = 2 * half + 1
    for i in range(rows):
        for k in range(2 * half):
            a = i * row + k
            faces.append((a, a + 1, a + row + 1, a + row))
    me = bpy.data.meshes.new("f")
    me.from_pydata(verts, [], faces)
    f = link(bpy.data.objects.new("f", me), M["gold"])
    s = f.modifiers.new("s", "SOLIDIFY")
    s.thickness, s.offset = .028, 0
    o.append(fused([baked(f)], M["gold"], .0055, 4))
    o.append(tube([spine(t) + Vector((0, -.018, 0)) for t in (0, .25, .5, .75, .96)], [.020, .017, .014, .010, .004], M["ivory"]))
    o.append(ball(tuple(spine(0) + Vector((0, -.03, 0))), .048, M["gold"]))
    return o


HORNS = [([(-.12, 0, .10), (-.13, 0, .28), (-.27, 0, .50), (-.44, -.02, .52), (-.53, -.04, .36)], [.205, .185, .135, .075, .028]),
         ([(0, -.10, .10), (0, -.07, .30), (.02, -.07, .52), (.075, -.09, .70), (.03, -.11, .86)], [.187, .187, .1375, .075, .0286]),
         ([(.12, 0, .10), (.13, 0, .28), (.27, 0, .50), (.44, -.02, .52), (.53, -.04, .36)], [.205, .185, .135, .075, .028])]


def jester_hat(M, trim):
    """The joker's: the hat of the logo."""
    o = []
    for (pts, radii), m in zip(HORNS, (M["suit"], M["ivory"], M["suit"])):
        o.append(fused([tube(pts, radii, m)], m, .0075, 8))
        o.append(ball(tuple(Vector(pts[-1]) + (Vector(pts[-1]) - Vector(pts[-2])).normalized() * .03), .058, M[trim]))
    o.append(fused([blob((0, 0, .20), (.312, .298, .11), M["suit"])], M["suit"], .0075, 6))
    o.append(band(.305, .135, .080, .030, M[trim]))
    return o


#: Where each suit wears its piece: across, up, and how far it leans. A heart has no point to wear it on, so it wears it on one side.
WORN = {"spade": (0, .055, -6), "club": (0, .07, -6), "diamond": (0, .08, -6), "heart": (-.02, .025, -8)}
SEAT = -.385


def picture(rank, kind, colour):
    s = scene(**FRAME, px=PX, samples=SAMPLES, threads=THREADS)
    M = dict(suit=mat("suit", ENAMEL[colour], .28, coat=.9), ivory=mat("ivory", IVORY, .3, coat=.7), pearl=mat("pearl", "#F3EADB", .16, coat=1),
             gold=mat("gold", "#FFCF5E", .29, metal=.85, coat=.3), silver=mat("silver", "#F1F2F7", .34, metal=.62, coat=.5), ink=mat("ink", INK, .25, coat=1))
    k = suit_size(kind)
    if rank == "ace":
        pieces = [group(enamel_suit(M, kind, k * ACE))]
        pieces[0].location = (0, 0, FRAME["z"])
    else:
        body = group(enamel_suit(M, kind, k))
        body.location = (0, 0, SEAT)
        if rank == "joker":
            hat, (x, z, lean), size = group(jester_hat(M, "gold" if colour == "red" else "silver")), (0, -.05, -5), .92
        else:
            hat = group({"king": crown, "queen": diadem, "jack": feathered_cap}[rank](M))
            (x, z, lean), size = WORN[kind], 1.12
        hat.location, hat.rotation_euler, hat.scale = (x, 0, z), (math.radians(9), math.radians(lean), 0), (size,) * 3
        pieces = [body, hat]
    group(pieces).rotation_euler = (math.radians(-2), 0, math.radians(-9))
    return s


SUIT_COLOURS = [("spade", "black", ""), ("club", "black", ""), ("heart", "red", ""), ("diamond", "red", ""), ("club", "green", "_green"), ("diamond", "blue", "_blue")]
FACES = {f"{rank}_of_{kind}s{deck}": (rank, kind, colour) for rank in ("king", "queen", "jack", "ace") for kind, colour, deck in SUIT_COLOURS}
FACES |= {"joker_colored": ("joker", "star", "red"), "joker_bw": ("joker", "star", "black")}

if __name__ == "__main__":
    out, names = os.path.abspath(sys.argv[1]), sys.argv[2:] or list(FACES)
    for name in names:
        s = picture(*FACES[name])
        s.render.filepath = os.path.join(out, name + ".png")
        bpy.ops.render.render(write_still=True)
        print("RENDERED", name, flush=True)
