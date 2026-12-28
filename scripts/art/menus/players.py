"""The ten players of the game, a bot or a person under each of five hats: <bot|person>_<crown|horns|nightcap|cone|topper>,
and each again with `_left` and `_right`, in the light of the lamp of a seat that has the table on that side."""

from scene import *


def horn(p, r, m, bm, br=0.052):
    o = tube(p, r, m)
    d = (Vector(p[-1]) - Vector(p[-2])).normalized()
    b = ball(Vector(p[-1]) + d * br * 0.55, br, bm)
    return o, b


THREE = [
    ([(-0.13, 0, 0.28), (-0.27, 0, 0.50), (-0.44, -0.02, 0.52), (-0.53, -0.04, 0.36)], [0.185, 0.135, 0.075, 0.028]),
    ([(0.0, 0.0, 0.30), (0.02, 0, 0.52), (0.075, -0.02, 0.70), (0.03, -0.04, 0.86)], [0.17, 0.125, 0.068, 0.026]),
    ([(0.13, 0, 0.28), (0.27, 0, 0.50), (0.44, -0.02, 0.52), (0.53, -0.04, 0.36)], [0.185, 0.135, 0.075, 0.028]),
]
TWO = [
    ([(-0.10, 0, 0.26), (-0.26, 0, 0.50), (-0.25, -0.02, 0.72), (-0.42, -0.05, 0.78)], [0.20, 0.15, 0.085, 0.03]),
    ([(0.10, 0, 0.26), (0.26, 0, 0.50), (0.25, -0.02, 0.72), (0.42, -0.05, 0.78)], [0.20, 0.15, 0.085, 0.03]),
]
ONE = [([(0, 0, 0.24), (-0.02, 0, 0.50), (0.10, -0.01, 0.70), (0.32, -0.04, 0.70), (0.40, -0.05, 0.54)], [0.25, 0.19, 0.12, 0.07, 0.028])]


def jester(horns=THREE, hat=IVORY, skin=IVORY, band="#15151A", visor="#050507", accent="#FF3A18", gold="#E9B64A"):
    objs = []
    W = mat("skin", skin, rough=0.28, coat=0.8, coat_rough=0.08)
    HM = mat("hat", hat, rough=0.3, coat=0.8, coat_rough=0.08)
    G = mat("gold", gold, rough=0.16, metal=1)
    B = mat("band", band, rough=0.25, coat=1)
    A = mat("acc", accent, rough=0.3, coat=0.8)
    V = mat("visor", visor, rough=0.06, coat=1, coat_rough=0.02)
    sx, sy, sz = 0.305, 0.290, 0.335
    head = ball((0, 0, 0), 1, W, (sx, sy, sz))
    objs.append(head)
    v = ball((0, 0, 0), 1, V, (sx * 1.06, sy * 1.11, sz * 1.04))
    apply(v)
    v = bpy.context.object
    lens = solid(rrect(0.565, 0.245, 0.112, 24), 0.8, 0.012, V, step=0.01)
    lens.location = (0, -0.42, -0.030)
    apply(lens)
    lens = bpy.context.object
    v = boolean(v, lens, "INTERSECT")
    objs.append(round_edges(v, 0.010))
    cap = ball((0, 0.0, 0), 1, HM, (sx * 1.09, sy * 1.10, sz * 1.07))
    apply(cap)
    cap = bpy.context.object
    bpy.ops.mesh.primitive_cube_add(size=2, location=(0, 0, 1.125))
    cut = bpy.context.object
    cut.rotation_euler = (math.radians(-5), 0, 0)
    apply(cut)
    cut = bpy.context.object
    cap = boolean(cap, cut, "INTERSECT")
    parts = [cap]
    for p, r in horns:
        o, b = horn(p, r, HM, G)
        parts.append(o)
        objs.append(b)
    cap = join(parts)
    rm = cap.modifiers.new("r", "REMESH")
    rm.mode = "VOXEL"
    rm.voxel_size = 0.0075
    rm.use_smooth_shade = True
    sm = cap.modifiers.new("s", "CORRECTIVE_SMOOTH")
    sm.factor = 0.5
    sm.iterations = 26
    sm.use_only_smooth = True
    apply(cap)
    cap = bpy.context.object
    cap.data.materials.clear()
    cap.data.materials.append(HM)
    smooth(cap)
    objs.append(cap)
    k = math.sqrt(1 - (0.125 / sz / 1.05) ** 2)
    n = 160
    rx, ry = sx * 1.10 * k, sy * 1.115 * k
    ring = Polygon([(rx * 1.035 * math.cos(t), ry * 1.035 * math.sin(t)) for t in [2 * math.pi * i / n for i in range(n)]]).difference(
        Polygon([(rx * 0.93 * math.cos(t), ry * 0.93 * math.sin(t)) for t in [2 * math.pi * i / n for i in range(n)]])
    )
    b = solid(ring, 0.062, 0.012, B, step=0.008)
    b.data.transform(Matrix.Rotation(-math.pi / 2, 4, "X"))
    b.rotation_euler = (math.radians(-5), 0, 0)
    b.location = (0, 0, 0.135)
    objs.append(b)
    objs.append(tube([(0, 0.02, -0.25), (0, 0.03, -0.62)], [0.12, 0.13], B))
    for row, (cnt, R, z, l, wd, m, tilt, off) in enumerate([(13, 0.13, -0.345, 0.50, 0.185, A, 56, 0.5), (13, 0.11, -0.295, 0.38, 0.165, W, 43, 0)]):
        for i in range(cnt):
            a = 2 * math.pi * (i + off) / cnt
            P = round_poly(Polygon([(0, 0.5 * l), (wd / 2, 0.08 * l), (0, -0.5 * l), (-wd / 2, 0.08 * l)]), 0.006)
            o = solid(P, 0.034, 0.012, m, flip=False, step=0.006)
            o.data.transform(Matrix.Translation((0, 0, -0.42 * l)))
            o.matrix_world = Matrix.Rotation(a, 4, "Z") @ Matrix.Translation((0, -R, z)) @ Matrix.Rotation(math.radians(-tilt), 4, "X")
            objs.append(o)
            if row == 1:
                tip = o.matrix_world @ Vector((0, 0, -0.93 * l))
                objs.append(ball(tip, 0.020, G))
    return group(objs, "jester")


def lathe(profile, m, n=128):
    v = [(r * math.cos(2 * math.pi * k / n), r * math.sin(2 * math.pi * k / n), z) for r, z in profile for k in range(n)]
    L = len(profile)
    f = [(i * n + k, i * n + (k + 1) % n, (i + 1) * n + (k + 1) % n, (i + 1) * n + k) for i in range(L - 1) for k in range(n)] + [
        tuple(range(n))[::-1],
        tuple((L - 1) * n + k for k in range(n)),
    ]
    me = bpy.data.meshes.new("l")
    me.from_pydata(v, [], f)
    me.materials.append(m)
    o = bpy.data.objects.new("l", me)
    link(o)
    b = o.modifiers.new("b", "BEVEL")
    b.width = 0.018
    b.segments = 5
    b.angle_limit = math.radians(35)
    apply(o)
    o = bpy.context.object
    smooth(o)
    return o


def named(g, name):
    return [x for x in g.children if x.data and x.data.materials and x.data.materials[0].name.startswith(name)]


def unmask(g):
    """A bare face with ears and hair, where a bot has its visor."""
    for x in named(g, "visor"):
        bpy.data.objects.remove(x)
    skin = named(g, "skin")[0].data.materials[0]
    for sx in (-1, 1):
        e = ball((sx * 0.303, 0.02, -0.045), 1, skin, (0.042, 0.058, 0.072))
        e.parent = g
    K = mat("hair", INK, rough=0.25, coat=1)
    parts = []
    for c, sc, r in [
        ((-0.13, -0.205, 0.125), (0.150, 0.085, 0.060), -20),
        ((0.045, -0.225, 0.132), (0.165, 0.085, 0.050), 10),
        ((0.19, -0.150, 0.095), (0.085, 0.085, 0.085), 40),
        ((-0.262, -0.05, 0.060), (0.050, 0.12, 0.085), 0),
        ((0.268, -0.05, 0.060), (0.045, 0.12, 0.085), 0),
    ]:
        x = ball((0, 0, 0), 1, K, sc)
        x.rotation_euler = (0, math.radians(r), 0)
        x.location = c
        parts.append(x)
    fuse(parts, K, 0.006, 10).parent = g


def crown():
    return jester(), 0, -14


def horns():
    return jester(horns=TWO, hat=INK, band=IVORY, accent=INK), 0, 12


def nightcap():
    return jester(horns=ONE, hat="#FF3A18", accent=INK), -0.02, -10


def cone():
    P, R = [(0, 0, 0.15), (0.0, 0, 0.42), (0.02, -0.01, 0.66), (0.05, -0.02, 0.80)], [0.308, 0.212, 0.115, 0.030]
    g = jester(horns=[(P, R)], hat="#FFC61A", accent="#FFC61A")
    K = mat("pom", INK, rough=0.25, coat=1)
    for z, y, r in ((0.365, -0.255, 0.052), (0.515, -0.178, 0.044), (0.640, -0.122, 0.036)):
        o = ball((0.0 if z < 0.6 else 0.02, y, z), r, K)
        o.parent = g
    return g, 0, -14


def topper():
    BLUE = mat("felt", "#1450D2", rough=0.3, coat=0.8, coat_rough=0.08)
    IV = mat("ribbon", IVORY, rough=0.25, coat=1)
    g = jester(horns=[], hat="#1450D2", band=IVORY, accent="#1450D2")
    t = group(
        [
            lathe([(0.445, 0.0), (0.465, 0.018), (0.445, 0.040), (0.30, 0.044)], BLUE),
            lathe([(0.275, 0.03), (0.262, 0.16), (0.275, 0.32), (0.325, 0.50), (0.318, 0.535), (0.26, 0.55)], BLUE),
            lathe([(0.286, 0.042), (0.281, 0.125)], IV),
        ],
        "top",
    )
    t.location = (0.012, 0.01, 0.205)
    t.rotation_euler = (math.radians(-7), math.radians(7), 0)
    t.scale = (1, 0.95, 1)
    t.parent = g
    return g, 0, 12


HATS = {"crown": crown, "horns": horns, "nightcap": nightcap, "cone": cone, "topper": topper}


def stand(g, x, turn):
    g.rotation_euler = (math.radians(-2), 0, math.radians(turn))
    g.location = (x, -0.05, -0.145)
    return g


def lamp(side):
    """The lamp over a seat on the move, from above and from the table's `side` of it: a warm key, an edge of light behind it, and so little besides that the far side keeps its shadow."""
    k = -1 if side == "left" else 1
    area((k * 2.8, -1.6, 2.6), (0, 0, 0.2), 0.8, 205, "#FFF1DE", size_y=0.8)
    area((k * 2.7, 1.5, 1.5), (0, 0, 0.25), 0.5, 300, "#FFE4BC", size_y=2.4)
    area((k * 2.6, -0.8, -0.2), (0, 0, 0), 0.35, 30, "#FFE6C6", size_y=2.6)
    a = area((-k * 1.2, -4.6, 0.6), (0, 0, 0), 3.4, 13, "#F1F2FF", size_y=2.4)
    a.visible_glossy = False


if __name__ == "__main__":
    s, name, px = start([f"{who}_{hat}{lit}" for who in ("bot", "person") for hat in HATS for lit in ("", "_left", "_right")], 1040, 16)
    camera(s, PW, PH, px, D)
    room = portals("#9A9CA6", "#D4D7E0", "#E6E9F2")
    who, hat, *side = name.split("_")
    lamp(*side) if side else studio("#FFFFFF")
    g, x, turn = HATS[hat]()
    if who == "person":
        unmask(g)
    render(name, [stand(g, x, turn)], [room, g])
