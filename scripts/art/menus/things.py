"""The four ways to play, each its thing (`<mode>`) and the inside of its card (`<mode>_inside`); the card's frame (`frame`);
the suits (`suit_<suit>`) and one link of the friends' chain (`link_<white|pink>`)."""

from scene import *
from players import crown, stand

STEM = path((-0.95, 0.6), [(-0.95, 3.2, -1.4, 4.5, -2.7, 5.3), (2.7, 5.3), (1.4, 4.5, 0.95, 3.2, 0.95, 0.6), (-0.95, 0.6)])


def suit(name):
    return SUITS[name].union(STEM) if name in ("spade", "club") else SUITS[name]


def globe():
    W = mat("pearl", "#F1F3F8", rough=0.26, coat=0.9, coat_rough=0.06)
    BL = mat("blue", "#1B43FF", rough=0.28, coat=0.9)
    CORE = mat("core", "#0212A0", rough=1, emit="#0A2CFF", strength=0.22)
    CORE.node_tree.nodes["Principled BSDF"].inputs["Specular IOR Level"].default_value = 0
    R = 0.425
    objs = [ball((0, 0, 0), R * 0.86, CORE)]
    N = 38
    names = ["spade", "heart", "club", "diamond"]
    tiles = {}

    def tile(name):
        P = round_poly(affinity.scale(suit(name), 0.0262, 0.0262, origin=(0, 0)), 0.004)
        o = solid(P, 0.085, 0.015, W, step=0.004, res=5)
        r = o.modifiers.new("r", "REMESH")
        r.mode = "VOXEL"
        r.voxel_size = 0.0032
        r.use_smooth_shade = True
        sm = o.modifiers.new("s", "SMOOTH")
        sm.factor = 0.5
        sm.iterations = 3
        apply(o)
        return bpy.context.object

    for n in names:
        tiles[n] = tile(n)
    for i in range(N):
        z = 1 - 2 * (i + 0.5) / N
        lat = math.asin(z)
        lon = i * math.pi * (3 - math.sqrt(5)) + 0.9
        me = tiles[names[(i * 3 + i // 4) % 4]].data.copy()
        q = Matrix.Rotation(lon, 4, "Z") @ Matrix.Rotation(-lat, 4, "X")
        for v in me.vertices:
            x, y, h = v.co
            ax, az = x / R, h / R
            rr = R - y
            v.co = q @ Vector((rr * math.sin(ax) * math.cos(az), -rr * math.cos(ax) * math.cos(az), rr * math.sin(az)))
        me.materials.clear()
        me.materials.append(BL if i % 6 == 4 else W)
        o = bpy.data.objects.new("tile", me)
        link(o)
        smooth(o)
        objs.append(o)
    for n in names:
        bpy.data.objects.remove(tiles[n])
    g = group(objs, "globe")
    g.rotation_euler = (math.radians(14), math.radians(-16), math.radians(8))
    g.location = (0, -0.05, 0.05)
    return g


def links():
    W = mat("pearl", "#F6F1F3", rough=0.26, coat=0.9, coat_rough=0.06)
    P = mat("pink", "#FF1F78", rough=0.28, coat=0.9)

    def ring(m):
        return solid(rrect(0.56, 0.80, 0.135, 24).difference(rrect(0.33, 0.57, 0.055, 24)), 0.115, 0.036, m, step=0.006)

    a = ring(W)
    b = ring(P)
    a.matrix_world = Matrix.Translation((-0.150, 0, 0.150)) @ Matrix.Rotation(math.radians(-24), 4, "Y") @ Matrix.Rotation(math.radians(24), 4, "Z")
    b.matrix_world = Matrix.Translation((0.150, 0, -0.130)) @ Matrix.Rotation(math.radians(-24), 4, "Y") @ Matrix.Rotation(math.radians(-24), 4, "Z")
    g = group([a, b], "links")
    g.location = (0, -0.05, 0.02)
    g.scale = (1.13,) * 3
    return g


def pair():
    W = mat("pearl", "#F1F6F4", rough=0.26, coat=0.9, coat_rough=0.06)
    K = mat("ink", "#0A1214", rough=0.22, coat=1)
    c = affinity.scale(SUITS["club"], 0.033, 0.033, origin=(0, 0))
    card = rrect(0.56, 0.80, 0.10, 24)

    def whole(m, cm):
        o = solid(card, 0.12, 0.030, m, flip=False, step=0.006)
        cc = round_poly(affinity.scale(c, 1.25, 1.25, origin=(0, 0)), 0.008)
        k = solid(cc, 0.12, 0.026, cm, flip=True, step=0.005)
        k.location = (0, -0.052, 0)
        return group([o, k], "w")

    hi = whole(W, K)
    lo = whole(K, W)
    hi.location = (-0.135, -0.12, 0.105)
    hi.rotation_euler = (math.radians(5), 0, 0)
    hi.rotation_euler[1] = math.radians(-13)
    lo.location = (0.135, 0.08, -0.105)
    lo.rotation_euler = (math.radians(-4), math.radians(13), 0)
    g = group([hi, lo], "pair")
    g.location = (0, -0.03, 0.01)
    g.rotation_euler = (0, 0, math.radians(9))
    return g


def bot():
    return stand(crown()[0], 0, -14)


# Each way to play: its thing, its walls, the end of its corridor and that end's glow, the light on the rim.
MODES = {
    "online": (globe, "#0D2BE0", "#1E5BFF", "#2F6BFF", "#CFE0FF"),
    "friends": (links, "#D90F6A", "#FF2F86", "#FF4B9A", "#FFD6E8"),
    "bots": (bot, "#E2260A", "#FF5A12", "#FF6A1C", "#FFD9C8"),
    "pass": (pair, "#009C92", "#10D6C2", "#25E0CC", "#D2FFF8"),
}


def frame(s, px):
    camera(s, PW, PH, px, 40)
    M = mat("frame", "#2B2C33", rough=0.38, metal=0.35, coat=0.6, coat_rough=0.12)
    f = solid(rrect(1, 1.4, 0.092, 32).difference(rrect(0.90, 1.30, 0.048, 32)), 0.07, 0.011, M, step=0.004, res=8)
    area((-2.4, -3.0, 3.2), (0, 0, 0), 2.2, 900, size_y=1.6)
    area((3, -1.6, 0.6), (0, 0, 0), 0.7, 420, size_y=3)
    area((-3, -1.2, -1), (0, 0, 0), 0.5, 160, size_y=3)
    area((0, -3, -3), (0, 0, 0), 3, 120, size_y=0.6)
    g = group([f])
    return g


def one_suit(s, px, name):
    studio("#FFFFFF", key=95, front=38)
    camera(s, 0.62, 0.62, px or 440, D)
    W = mat("pearl", "#F4F2F1", rough=0.26, coat=0.9, coat_rough=0.06)
    o = solid(round_poly(affinity.scale(suit(name), 0.05, 0.05, origin=(0, 0)), 0.008), 0.12, 0.03, W, step=0.004, res=6)
    g = group([fuse([o], W, 0.004, 4)], "g")
    g.rotation_euler = (math.radians(8), 0, math.radians(-12))
    return g


def one_link(s, px, name):
    studio("#FFFFFF", key=95, front=38)
    camera(s, 1.0, 0.62, px or 640, D)
    m = mat("link", *{"white": ("#F4F2F1", 0.26), "pink": ("#FF1F78", 0.28)}[name], coat=0.9, coat_rough={"white": 0.06, "pink": 0.04}[name])
    g = group([solid(rrect(0.86, 0.46, 0.20, 28).difference(rrect(0.60, 0.20, 0.09, 28)), 0.13, 0.055, m, step=0.006)], "g")
    g.rotation_euler = (math.radians(18), 0, math.radians(-8))
    return g


if __name__ == "__main__":
    names = [*MODES, *(m + "_inside" for m in MODES), "frame", *("suit_" + n for n in SUITS), "link_white", "link_pink"]
    s, name, px = start(names, 0, 16)
    kind, _, which = name.partition("_")
    if kind in MODES:
        thing, wall, deep, glow, rim = MODES[kind]
        if name == "bots_inside":
            # In a plain light: finish.py takes the shade of every portrait's back from it as well, and its tones are matched to this one.
            wall, deep, glow, rim = "#9A9CA6", "#D4D7E0", "#E6E9F2", "#FFFFFF"
        camera(s, PW, PH, px or 1560, D)
        room = portals(wall, deep, glow)
        studio(rim)
        g = thing()
        render(name, [room if which else g], [room, g])
    else:
        g = {"frame": lambda: frame(s, px or 1560), "suit": lambda: one_suit(s, px, which), "link": lambda: one_link(s, px, which)}[kind]()
        render(name, [g], [g])
