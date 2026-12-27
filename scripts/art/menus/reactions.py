"""What a seat answers with: laugh, angry, shock, joker, fire, clap, bomb, crown."""

import scene
from scene import *
import bmesh  # only there once bpy is loaded
from players import THREE, jester

s, kind, px = start(["laugh", "angry", "shock", "joker", "fire", "clap", "bomb", "crown"], 512, 64)


def solid(*a, **k):
    return scene.solid(*a, **{"flip": False, **k})


SX, SY, SZ = 0.36, 0.34, 0.37
RED = "#E0230F"


def enamel(n, c, **k):
    return mat(n, c, **{**dict(rough=0.27, coat=0.9, coat_rough=0.07), **k})


W = enamel("w", IVORY)
R = enamel("r", RED)
K = enamel("k", INK, rough=0.22, coat=1)
G = (
    mat("g", "#F2B62C", rough=0.20, metal=0.72, coat=0.6, coat_rough=0.08)
    if kind in ("fire", "clap", "bomb", "crown")
    else mat("g", GOLD, rough=0.16, metal=1)
)
V = mat("visor", "#050507", rough=0.06, coat=1, coat_rough=0.02)
LIT = mat("lit", "#FFF3D9", rough=0.4, emit="#FFF1D2", strength=0.85)
BLUE = enamel("b", "#2F7BFF", rough=0.12, coat=1)


def on_head(shape, k, m, bev=0.010, sc=(1, 1, 1)):
    """`shape` (XZ) cut from a shell `k` times the head."""
    v = ball((0, 0, 0), 1, m, (SX * k * sc[0], SY * k * sc[1], SZ * k * sc[2]))
    apply(v)
    v = bpy.context.object
    c = solid(shape, 1.0, 0.006, m, step=0.008)
    c.location = (0, -0.52, 0)
    apply(c)
    c = bpy.context.object
    v = boolean(v, c, "INTERSECT")
    return round_edges(v, bev)


def at(p, x, z, a=0, sx=1, sz=1):
    return affinity.translate(affinity.rotate(affinity.scale(p, sx, sz, origin=(0, 0)), a, origin=(0, 0)), x, z)


def stroke(pts, w):
    return LineString(pts).buffer(w / 2, quad_segs=16)


def arc(r, a0, a1, w, rz=None):
    return stroke(
        [(r * math.cos(math.radians(a0 + (a1 - a0) * i / 24)), (rz or r) * math.sin(math.radians(a0 + (a1 - a0) * i / 24))) for i in range(25)], w
    )


def face(skin, eyes, mouth, visor=rrect(0.62, 0.44, 0.17, 24), zv=-0.03, extra=[]):
    o = [ball((0, 0, 0), 1, skin, (SX, SY, SZ)), on_head(at(visor, 0, zv), 1.055, V, 0.012)]
    for e in eyes + mouth:
        o.append(on_head(e, 1.085, LIT, 0.005))
    return o + extra


def hand(m, flip=1, curl=0):
    """A right hand's back in XZ, fingers up; about .62 tall."""
    p = [solid(round_poly(Polygon([(-0.135, -0.15), (0.115, -0.15), (0.165, 0.10), (-0.165, 0.12)]), 0.05), 0.15, 0.07, m, step=0.01)]
    for x, l, a, r in ((-0.125, 0.20, 7, 0.044), (-0.043, 0.265, 2, 0.047), (0.043, 0.25, -3, 0.046), (0.122, 0.185, -9, 0.041)):
        t = math.radians(a)
        d = Vector((-math.sin(t), 0, math.cos(t)))
        b = Vector((x, 0, 0.08))
        p.append(
            tube([b, b + d * l * 0.55 + Vector((0, -curl * 0.3, 0)), b + d * l + Vector((0, -curl, 0))], [r * 1.02, r * 1.0, r * 0.88], m, ends=True)
        )
        p.append(ball(b + d * l + Vector((0, -curl, 0)), r * 0.9, m))
    b = Vector((-0.12, -0.01, -0.07))
    e = Vector((-0.255, -0.05, 0.075))
    p += [tube([b, Vector((-0.205, -0.04, -0.01)), e], [0.062, 0.055, 0.046], m), ball(e, 0.047, m)]
    p.append(tube([(0, 0, -0.10), (0, 0, -0.24)], [0.10, 0.092], m))
    h = fuse(p, m, 0.0055, 5)
    if flip < 0:
        h.scale = (-1, 1, 1)
        apply(h)
        h = bpy.context.object
        h.data.flip_normals()
    return h


def cuff(m, z=-0.255, r=0.115, h=0.085):
    b = []
    for zz, rr in ((z, r),):
        bpy.ops.mesh.primitive_cylinder_add(vertices=96, radius=rr, depth=h, location=(0, 0, zz))
        c = bpy.context.object
        c.scale = (1, 0.8, 1)
        apply(c)
        c = bpy.context.object
        bv = c.modifiers.new("b", "BEVEL")
        bv.width = 0.028
        bv.segments = 6
        bv.angle_limit = math.radians(40)
        apply(c)
        c = bpy.context.object
        c.data.materials.append(m)
        smooth(c)
        b.append(c)
    return b


FLAME = path(
    (0, -0.40),
    [
        (-0.20, -0.40, -0.31, -0.27, -0.31, -0.10),
        (-0.31, 0.06, -0.215, 0.12, -0.175, 0.23),
        (-0.15, 0.18, -0.13, 0.15, -0.115, 0.10),
        (-0.07, 0.22, -0.06, 0.34, 0.065, 0.47),
        (0.05, 0.33, 0.10, 0.27, 0.165, 0.16),
        (0.19, 0.20, 0.195, 0.24, 0.19, 0.29),
        (0.27, 0.17, 0.31, 0.05, 0.31, -0.10),
        (0.31, -0.27, 0.20, -0.40, 0, -0.40),
    ],
)
w = 1.0
if kind == "laugh":
    eyes = [at(arc(0.092, 20, 160, 0.052, 0.085), x, 0.045, a) for x, a in ((-0.150, 7), (0.150, -7))]
    grin = round_poly(
        Polygon(
            [(-0.175, -0.075), (0.175, -0.075)]
            + [(0.175 * math.cos(math.radians(-t)), -0.075 + 0.155 * math.sin(math.radians(-t))) for t in range(0, 181, 6)]
        ),
        0.018,
    )
    ex = []
    for sx in (-1, 1):
        d = path(
            (0, 0.12),
            [
                (-0.035, 0.045, -0.066, 0.01, -0.066, -0.035),
                (-0.066, -0.075, -0.035, -0.10, 0, -0.10),
                (0.035, -0.10, 0.066, -0.075, 0.066, -0.035),
                (0.066, 0.01, 0.035, 0.045, 0, 0.12),
            ],
        )
        o = solid(at(d, 0, 0), 0.11, 0.05, BLUE, step=0.006)
        o = fuse([o], BLUE, 0.004, 4)
        o.location = (sx * 0.355, -0.20, -0.055)
        o.rotation_euler = (0, math.radians(sx * -28), 0)
        ex.append(o)
    g = group(face(W, eyes, [grin], extra=ex), "g")
    g.rotation_euler = (math.radians(-7), math.radians(-9), math.radians(4))
    g.location = (0, 0, -0.005)
elif kind == "angry":
    eyes = []
    for x in (-1, 1):
        e = at(rrect(0.125, 0.125, 0.050, 16), x * 0.145, 0.035).difference(
            Polygon([(x * 0.02, 0.045), (x * 0.34, 0.175), (x * 0.34, 0.4), (x * 0.02, 0.4)])
        )
        eyes.append(round_poly(e, 0.012))
    mouth = [stroke([(-0.125, -0.165), (-0.075, -0.125), (-0.025, -0.165), (0.025, -0.125), (0.075, -0.165), (0.125, -0.125)], 0.042)]
    ex = []
    for x in (-1, 1):
        b = [
            ball(Vector((x * a, -0.10, z)), r, W)
            for a, z, r in ((0.335, -0.185, 0.060), (0.405, -0.135, 0.074), (0.41, -0.230, 0.058), (0.475, -0.185, 0.052))
        ]
        ex.append(fuse(b, W, 0.005, 4))
    g = group(face(R, eyes, mouth, extra=ex), "g")
    g.rotation_euler = (math.radians(9), 0, math.radians(-7))
    w = 1.16
    g.location = (0, 0, 0.0)
elif kind == "shock":
    eyes = [Point(x, 0.055).buffer(0.090, 32).difference(Point(x, 0.055).buffer(0.043, 32)) for x in (-0.140, 0.140)]
    mouth = [at(Point(0, 0).buffer(0.062, 32), 0, -0.150, 0, 0.92, 1.25)]
    C = enamel("c", "#2458E6")
    ex = []
    for x in (-1, 1):
        h = hand(W, -x, 0.05)
        h.scale = (0.80, 0.80, 0.80)
        h.rotation_euler = (math.radians(-6), math.radians(-x * -13), math.radians(x * 34))
        h.location = (x * 0.325, -0.235, -0.235)
        ex.append(h)
    g = group(face(C, eyes, mouth, visor=rrect(0.58, 0.48, 0.18, 24), zv=-0.02, extra=ex), "g")
    g.rotation_euler = (math.radians(-4), 0, 0)
    w = 1.22
    g.location = (0, 0, 0.05)
elif kind == "joker":
    j = jester(horns=THREE, hat=RED, band=INK, visor="#050507")
    keep = [o for o in kids(j)]
    heads = [o for o in keep if o.type == "MESH"]
    k = SX / 0.305
    for o in heads:
        n = o.data.materials[0].name if o.data.materials else ""
        z = o.matrix_world.translation.z
        drop = n.startswith(("skin", "visor", "acc")) or (n.startswith("band") and o.name.startswith("tube")) or (n.startswith("gold") and z < -0.1)
        if drop:
            bpy.data.objects.remove(o)
    j.scale = (k * 0.90, k, k * 0.74)
    j.location = (0, 0, 0.075)
    cap = [o for o in kids(j) if o.type == "MESH" and o.data.materials[0].name.startswith("hat")][0]
    bm = bmesh.new()
    bm.from_mesh(cap.data)
    bmesh.ops.bisect_plane(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:], plane_co=(0, 0, 0), plane_no=(1, 0, 0))
    cap.data.materials.append(K)
    for f in bm.faces:
        f.material_index = 1 if f.calc_center_median().x > 0 else 0
    bm.to_mesh(cap.data)
    bm.free()
    smooth(cap)
    eyes = [at(Polygon([(0, -0.092), (0.066, 0), (0, 0.092), (-0.066, 0)]).buffer(0.008), x, 0.045) for x in (-0.150, 0.150)]
    grin = round_poly(
        Polygon(
            [(-0.215 + 0.43 * i / 30, -0.075 - 0.105 * math.sin(math.pi * i / 30)) for i in range(31)]
            + [(0.215 - 0.43 * i / 30, -0.075 - 0.175 * math.sin(math.pi * i / 30)) for i in range(31)]
        ).buffer(0.012),
        0.006,
    )
    nose = ball((0, -0.385, -0.035), 0.062, R)
    f = group(face(W, eyes, [grin], visor=rrect(0.60, 0.38, 0.16, 24), zv=-0.055, extra=[nose]), "f")
    f.parent = None
    g = group([j, f], "g")
    g.rotation_euler = (math.radians(-2), math.radians(7), math.radians(7))
    g.location = (0.0, 0, -0.20)
    w = 1.42
elif kind == "fire":
    O = mat("o", "#F2B62C", rough=0.20, metal=0.72, coat=0.6, coat_rough=0.08)
    Y = enamel("y", IVORY)
    parts = []
    a = fuse([solid(FLAME, 0.24, 0.10, W, step=0.008)], W, 0.005, 8)
    parts.append(a)
    b = fuse([solid(at(FLAME, 0.008, -0.075, 0, 0.68, 0.70), 0.20, 0.09, O, step=0.008)], O, 0.0045, 6)
    b.location = (0, -0.10, 0)
    parts.append(b)
    c = fuse([solid(at(FLAME, -0.005, -0.170, 0, -0.40, 0.42), 0.16, 0.065, Y, step=0.006)], Y, 0.0035, 5)
    c.location = (0, -0.18, 0)
    parts.append(c)
    g = group(parts, "g")
    g.rotation_euler = (math.radians(4), 0, math.radians(-16))
    g.location = (0, 0, -0.03)
    w = 1.0
elif kind == "clap":
    parts = []

    def arm(fl, c, cur=0.03):
        h = hand(W, fl, cur)
        return group([h] + cuff(c) + [ball((0, -0.10, -0.255), 0.030, G)], "arm")

    A = arm(1, G)
    A.location = (0.085, -0.13, -0.075)
    A.rotation_euler = (0, math.radians(-24), math.radians(-20))
    B = arm(-1, G)
    B.location = (-0.085, 0.10, 0.0)
    B.rotation_euler = (0, math.radians(10), math.radians(25))
    ticks = []
    for x, z, a in ((-0.36, 0.34, 48), (-0.415, 0.215, 78), (-0.27, 0.435, 22)):
        t = math.radians(a)
        d = Vector((-math.sin(t), 0, math.cos(t)))
        p = Vector((x, 0, z))
        ticks.append(tube([p - d * 0.035, p + d * 0.035], [0.020, 0.020], mat("gy", "#FFC61E", rough=0.28, coat=0.9)))
        for e in (-1, 1):
            ticks.append(ball(p + d * 0.035 * e, 0.020, ticks[0].data.materials[0]))
    g = group([A, B] + ticks, "g")
    w = 1.06
    g.location = (0.045, 0, -0.055)
elif kind == "bomb":
    B = enamel("b2", IVORY)
    o = [ball((0, 0, 0), 0.355, B)]
    bpy.ops.mesh.primitive_cylinder_add(vertices=96, radius=0.125, depth=0.12, location=(0, 0, 0.365))
    c = bpy.context.object
    bv = c.modifiers.new("b", "BEVEL")
    bv.width = 0.025
    bv.segments = 5
    bv.angle_limit = math.radians(40)
    apply(c)
    c = bpy.context.object
    c.data.materials.append(G)
    smooth(c)
    o.append(c)
    o.append(tube([(0, 0, 0.40), (0.02, 0, 0.51), (0.12, 0, 0.565), (0.215, -0.02, 0.52)], [0.032] * 4, W))
    FL = at(FLAME, 0, 0, 0, 0.36, 0.36)
    f1 = fuse([solid(FL, 0.10, 0.045, R, step=0.006)], G, 0.0035, 5)
    f1.location = (0.245, -0.03, 0.565)
    f1.rotation_euler = (0, math.radians(18), 0)
    f2 = fuse([solid(at(FLAME, 0, -0.05, 0, 0.21, 0.21), 0.08, 0.035, R, step=0.004)], W, 0.0025, 4)
    f2.location = (0.240, -0.075, 0.565)
    f2.rotation_euler = (0, math.radians(18), 0)
    o += [f1, f2]
    stem = path((-0.95, 0.6), [(-0.95, 3.2, -1.4, 4.5, -2.7, 5.3), (2.7, 5.3), (1.4, 4.5, 0.95, 3.2, 0.95, 0.6), (-0.95, 0.6)])
    sp = at(SUITS["spade"].union(stem), 0, 0.01, 0, 0.036, -0.036)
    SX = SY = SZ = 0.355
    sp = on_head(affinity.scale(sp, 1, 1), 1.03, G, 0.008)
    o.append(sp)
    g = group(o, "g")
    g.rotation_euler = (math.radians(8), math.radians(9), math.radians(-9))
    g.location = (-0.03, 0, -0.13)
    w = 1.14
elif kind == "crown":
    Y = mat("gold2", "#F2B62C", rough=0.20, metal=0.72, coat=0.6, coat_rough=0.08)
    n = 5
    N = 360
    rb, rt = 0.33, 0.40
    me = bpy.data.meshes.new("c")
    vs = []
    fs = []

    def top(a):
        u = (a * n / (2 * math.pi)) % 1
        d = abs(u - 0.5) * 2  # 0 at a point, 1 in a valley
        return 0.075 + 0.245 * (1 - d) ** 0.92

    for i in range(N):
        a = 2 * math.pi * i / N - math.pi / 2 - math.pi / n
        for z, th in ((-0.22, 0), (None, 0), (None, 1), (-0.22, 1)):
            zz = top(2 * math.pi * i / N) if z is None else z
            r = rb + (rt - rb) * ((zz + 0.22) / 0.54) - 0.045 * th
            vs.append((r * math.cos(a), r * 0.94 * math.sin(a), zz))
    for i in range(N):
        j = (i + 1) % N
        for q in range(4):
            fs.append((i * 4 + q, j * 4 + q, j * 4 + (q + 1) % 4, i * 4 + (q + 1) % 4))
    me.from_pydata(vs, [], fs)
    c = bpy.data.objects.new("c", me)
    link(c, Y)
    c = fuse([c], Y, 0.0055, 7)
    o = [c]
    for i in range(n):
        a = 2 * math.pi * (i + 0.5) / n - math.pi / 2 - math.pi / n
        o.append(ball((rt * 1.0 * math.cos(a), rt * 0.94 * math.sin(a), 0.345), 0.058, W))
        b = 2 * math.pi * (i + 0.5) / n - math.pi / 2 - math.pi / n
        j = ball((0, 0, 0), 0.048, W, (1, 0.5, 1.1))
        j.location = ((rb + 0.012) * math.cos(b), (rb + 0.012) * 0.94 * math.sin(b), -0.055)
        j.rotation_euler = (0, 0, b + math.pi / 2)
        o.append(j)
    for z, rr in ((-0.215, 0.338), (-0.125, 0.352)):
        bpy.ops.mesh.primitive_torus_add(location=(0, 0, z), major_radius=rr, minor_radius=0.026, major_segments=160, minor_segments=24)
        t = bpy.context.object
        t.scale = (1, 0.94, 1)
        t.data.materials.append(Y)
        smooth(t)
        o.append(t)
    v = ball((0, 0, -0.05), 1, enamel("v", "#8A5A10", rough=0.5, coat=0), (0.31, 0.29, 0.20))
    o.append(v)
    g = group(o, "g")
    g.rotation_euler = (math.radians(13), math.radians(-6), math.radians(14))
    g.location = (0, 0, -0.04)
    w = 1.02
camera(s, w, w, px, D)
studio("#FFFFFF", key=95, front=38)
if kind in ("crown", "clap"):
    area((0.2, -3.2, -1.6), (0, 0, 0), 2.6, 26, size_y=0.8)
if kind == "bomb":
    area((-2.6, 0.9, -0.5), (0, 0, -0.1), 0.7, 150, "#DCE4FF", size_y=2.8)
    area((-0.6, 0.9, -2.6), (0, 0, -0.1), 2.6, 150, "#DCE4FF", size_y=0.7)
render(kind, [g], [g])
