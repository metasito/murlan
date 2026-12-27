"""What every scene here shares: outlines, solids, enamel, light, camera, and the inside of a card. X right, Z up, the
camera at -Y. A scene is run as `python <scene>.py <name> <out> [px] [samples]` and writes <out>/<name>.png."""

import math, os, sys
import bpy
from mathutils import Matrix, Vector
from shapely import affinity
from shapely.geometry import LineString, Point, Polygon
from shapely.ops import unary_union

OUT = "."
PW, PH = 1.3, 1.7  # a plate, in card widths
D = 5.2
IVORY, INK, GOLD = "#F4F1EC", "#17171C", "#E9B64A"


def start(names, px, samples):
    global OUT
    if len(sys.argv) < 3 or sys.argv[1] not in names:
        raise SystemExit(f"{os.path.basename(sys.argv[0])} <name> <out> [px] [samples]; a name is one of: {' '.join(names)}")
    OUT = sys.argv[2]
    os.makedirs(OUT, exist_ok=True)
    given = [int(v) for v in sys.argv[3:5]]
    s = reset()
    s.cycles.samples = given[1] if len(given) > 1 else samples
    if "THREADS" in os.environ:
        s.render.threads_mode = "FIXED"
        s.render.threads = int(os.environ["THREADS"])
    return s, sys.argv[1], given[0] if given else px


def srgb(h):
    h = h.lstrip("#")
    c = [int(h[i : i + 2], 16) / 255 for i in (0, 2, 4)]
    return tuple((x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4) for x in c) + (1,)


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    s = bpy.context.scene
    s.render.engine = "CYCLES"
    s.cycles.device = "CPU"
    s.cycles.use_denoising = True
    s.cycles.max_bounces = 5
    s.cycles.sample_clamp_indirect = 6
    s.render.film_transparent = True
    s.view_settings.view_transform = "Khronos PBR Neutral"
    s.world = bpy.data.worlds.new("w")
    s.world.use_nodes = True
    s.world.node_tree.nodes["Background"].inputs[0].default_value = (0, 0, 0, 1)
    s.render.image_settings.file_format = "PNG"
    s.render.image_settings.color_mode = "RGBA"
    return s


# X right, Z up, camera at -Y. The frame is `w` x `h` world units at y=0.
def camera(s, w, h, px, dist=5.2, z=0, x=0):
    c = bpy.data.cameras.new("c")
    o = bpy.data.objects.new("c", c)
    s.collection.objects.link(o)
    o.location = (x, -dist, z)
    o.rotation_euler = (math.pi / 2, 0, 0)
    c.sensor_fit = "HORIZONTAL"
    c.angle = 2 * math.atan(w / 2 / dist)
    s.render.resolution_x = round(px)
    s.render.resolution_y = round(px * h / w)
    s.camera = o
    return o


def mat(name, color, rough=0.3, metal=0, coat=0, emit=None, strength=0, sheen=0, trans=0, ior=1.5, sss=0, coat_rough=0.04):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes["Principled BSDF"]
    i = b.inputs
    i["Base Color"].default_value = srgb(color)
    i["Roughness"].default_value = rough
    i["Metallic"].default_value = metal
    i["Coat Weight"].default_value = coat
    i["Coat Roughness"].default_value = coat_rough
    i["IOR"].default_value = ior
    i["Transmission Weight"].default_value = trans
    if emit:
        i["Emission Color"].default_value = srgb(emit)
        i["Emission Strength"].default_value = strength
    if sss:
        i["Subsurface Weight"].default_value = sss
        i["Subsurface Radius"].default_value = (0.06, 0.06, 0.06)
    return m


def link(o, m=None, col=None):
    (col or bpy.context.scene.collection).objects.link(o)
    if m:
        o.data.materials.clear()
        o.data.materials.append(m)
    return o


def smooth(o):
    for p in o.data.polygons:
        p.use_smooth = True


def area(loc, to, size, power, color="#ffffff", size_y=None, cam=False, shape="RECTANGLE", spread=math.pi):
    l = bpy.data.lights.new("l", "AREA")
    l.energy = power
    l.color = srgb(color)[:3]
    l.shape = shape
    l.size = size
    l.size_y = size_y or size
    l.spread = spread
    o = bpy.data.objects.new("l", l)
    o.location = loc
    o.rotation_euler = (Vector(to) - Vector(loc)).to_track_quat("-Z", "Y").to_euler()
    link(o)
    o.visible_camera = cam
    return o


def bez(p0, p1, p2, p3, n=24):
    return [
        tuple((1 - t) ** 3 * a + 3 * (1 - t) ** 2 * t * b + 3 * (1 - t) * t * t * c + t**3 * d for a, b, c, d in zip(p0, p1, p2, p3))
        for t in [k / n for k in range(n)]
    ]


def path(start, segs):
    pts = []
    p = start
    for s in segs:
        if len(s) == 2:
            pts.append(p)
            p = s
        else:
            c = [(s[i], s[i + 1]) for i in (0, 2, 4)]
            pts += bez(p, *c)
            p = c[2]
    return Polygon(pts).buffer(0)


SUITS = {
    "heart": path(
        (0, 4.7),
        [
            (-1.7, 2.5, -4.7, 0.5, -4.7, -1.8),
            (-4.7, -3.8, -3.3, -4.8, -2.1, -4.8),
            (-0.9, -4.8, -0.2, -3.9, 0, -3.1),
            (0.2, -3.9, 0.9, -4.8, 2.1, -4.8),
            (3.3, -4.8, 4.7, -3.8, 4.7, -1.8),
            (4.7, 0.5, 1.7, 2.5, 0, 4.7),
        ],
    ),
    "diamond": Polygon([(0, -4.9), (3.7, 0), (0, 4.9), (-3.7, 0)]),
    "spade": path(
        (0, -4.9),
        [
            (-0.6, -3.6, -4.6, -0.6, -4.6, 1.6),
            (-4.6, 3.2, -3.4, 4, -2.4, 4),
            (-1.4, 4, -0.7, 3.5, -0.3, 2.8),
            (-0.5, 3.9, -1.3, 4.6, -2.2, 5),
            (2.2, 5),
            (1.3, 4.6, 0.5, 3.9, 0.3, 2.8),
            (0.7, 3.5, 1.4, 4, 2.4, 4),
            (3.4, 4, 4.6, 3.2, 4.6, 1.6),
            (4.6, -0.6, 0.6, -3.6, 0, -4.9),
        ],
    ),
}
_stem = path((-0.45, 0), [(-0.45, 2.6, -1.0, 4.4, -2.2, 5), (2.2, 5), (1.0, 4.4, 0.45, 2.6, 0.45, 0), (-0.45, 0)])
SUITS["club"] = unary_union(
    [
        Point(0, -2.45).buffer(2.35, 64),
        Point(-2.65, 1.15).buffer(2.35, 64),
        Point(2.65, 1.15).buffer(2.35, 64),
        Polygon([(-1.2, -1), (1.2, -1), (0.6, 1.6), (-0.6, 1.6)]),
        _stem,
    ]
)


def round_poly(p, r):
    return p.buffer(-r, quad_segs=16).buffer(2 * r, quad_segs=16).buffer(-r, quad_segs=16) if r else p


def rrect(w, h, r, n=20):
    return Polygon([(-w / 2 + r, -h / 2 + r), (w / 2 - r, -h / 2 + r), (w / 2 - r, h / 2 - r), (-w / 2 + r, h / 2 - r)]).buffer(r, quad_segs=n)


# A solid from a flat outline: outline in XZ (z up), thickness along Y, rounded edges of radius `bev`.
def solid(poly, depth, bev, m, flip=True, res=6, step=None):
    polys = [poly] if poly.geom_type == "Polygon" else list(poly.geoms)
    cu = bpy.data.curves.new("s", "CURVE")
    cu.dimensions = "2D"
    cu.fill_mode = "BOTH"
    for P in polys:
        P = P.buffer(-bev, quad_segs=16)
        for Pg in ([P] if P.geom_type == "Polygon" else P.geoms):
            for ring in [Pg.exterior, *Pg.interiors]:
                L = ring.length
                n = max(24, int(L / (step or L / 160)))
                pts = [ring.interpolate(k / n, normalized=True).coords[0] for k in range(n)]
                sp = cu.splines.new("POLY")
                sp.points.add(n - 1)
                sp.use_cyclic_u = True
                for k, (x, y) in enumerate(pts):
                    sp.points[k].co = (x, (-y if flip else y), 0, 1)
    cu.extrude = max(0, depth / 2 - bev)
    cu.bevel_depth = bev
    cu.bevel_resolution = res
    o = bpy.data.objects.new("s", cu)
    link(o)
    dg = bpy.context.evaluated_depsgraph_get()
    me = bpy.data.meshes.new_from_object(o.evaluated_get(dg))
    bpy.data.objects.remove(o)
    me.transform(Matrix.Rotation(math.pi / 2, 4, "X"))
    me.materials.clear()
    me.materials.append(m)
    n = bpy.data.objects.new("solid", me)
    link(n)
    smooth(n)
    try:
        me.set_sharp_from_angle(angle=math.radians(32))
    except Exception:
        pass
    return n


def tube(pts, radii, m, res=16, resu=24, ends=True):
    cu = bpy.data.curves.new("t", "CURVE")
    cu.dimensions = "3D"
    cu.bevel_depth = 1
    cu.bevel_resolution = res
    cu.resolution_u = resu
    cu.use_fill_caps = ends
    sp = cu.splines.new("BEZIER")
    sp.bezier_points.add(len(pts) - 1)
    for b, p, r in zip(sp.bezier_points, pts, radii):
        b.co = p
        b.radius = r
        b.handle_left_type = b.handle_right_type = "AUTO"
    o = bpy.data.objects.new("t", cu)
    link(o)
    bpy.context.view_layer.update()
    dg = bpy.context.evaluated_depsgraph_get()
    me = bpy.data.meshes.new_from_object(o.evaluated_get(dg))
    bpy.data.objects.remove(o)
    me.materials.clear()
    me.materials.append(m)
    n = bpy.data.objects.new("tube", me)
    link(n)
    smooth(n)
    return n


def ball(loc, r, m, scale=(1, 1, 1)):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=96, ring_count=48, radius=r, location=loc)
    o = bpy.context.object
    o.scale = scale
    o.data.materials.append(m)
    smooth(o)
    return o


def apply(o):
    bpy.context.view_layer.objects.active = o
    for x in bpy.context.selected_objects:
        x.select_set(False)
    o.select_set(True)
    bpy.ops.object.convert(target="MESH")
    return bpy.context.object


def boolean(a, b, op):
    md = a.modifiers.new("b", "BOOLEAN")
    md.object = b
    md.operation = op
    md.solver = "EXACT"
    apply(a)
    bpy.data.objects.remove(b)
    return a


def join(parts):
    for x in bpy.context.selected_objects:
        x.select_set(False)
    for x in parts:
        x.select_set(True)
    bpy.context.view_layer.objects.active = parts[0]
    if len(parts) > 1:
        bpy.ops.object.join()
    return bpy.context.object


def fuse(parts, m, vox=0.006, it=8, f=0.5):
    """One skin over all of `parts`, as if cast in one."""
    out = []
    for p in parts:
        apply(p)
        out.append(bpy.context.object)
    o = join(out)
    r = o.modifiers.new("r", "REMESH")
    r.mode = "VOXEL"
    r.voxel_size = vox
    r.use_smooth_shade = True
    sm = o.modifiers.new("s", "SMOOTH")
    sm.factor = f
    sm.iterations = it
    apply(o)
    o = bpy.context.object
    o.data.materials.clear()
    o.data.materials.append(m)
    smooth(o)
    return o


def round_edges(o, width, segments=4):
    b = o.modifiers.new("b", "BEVEL")
    b.width = width
    b.segments = segments
    b.angle_limit = math.radians(40)
    apply(o)
    o = bpy.context.object
    smooth(o)
    try:
        o.data.set_sharp_from_angle(angle=math.radians(50))
    except Exception:
        pass
    return o


def group(objs, name="g"):
    e = bpy.data.objects.new(name, None)
    link(e)
    for o in objs:
        o.parent = e
    return e


def kids(e):
    return [e] + [c for k in e.children for c in kids(k)]


def render(name, show, everything):
    """Only `show` is seen by the camera; the rest still lights and shades it."""
    keep = set()
    for g in show:
        keep |= set(kids(g))
    st = []
    for g in everything:
        for o in kids(g):
            if o.type == "MESH":
                st.append((o, o.visible_camera))
                o.visible_camera = o in keep
    bpy.context.scene.render.filepath = os.path.join(os.path.abspath(OUT), name + ".png")
    bpy.ops.render.render(write_still=True)
    for o, v in st:
        o.visible_camera = v
    print("RENDERED", name, flush=True)


def portals(col, deep, glow, n=3, w0=0.90, h0=1.30, step=(0.17, 0.21), z0=0.35, dz=0.5, rough=0.34, wide=0, big=8):
    """Nested card-shaped openings going away from us: the inside of every card."""
    objs = []
    m = mat("wall", col, rough=rough, coat=0.35, coat_rough=0.25)
    for k in range(n):
        y = z0 + dz * k
        f = (D + y) / D
        w, h = (w0 - step[0] * k + wide) * f, (h0 - step[1] * k) * f
        r = 0.13 * f * (1 - 0.12 * k)
        P = rrect(big, big, 0.1, 4).difference(rrect(w, h, r))
        o = solid(P, 0.16, 0.018, m, step=0.02)
        o.location = (0, y, 0)
        objs.append(o)
    y = z0 + dz * n + 0.35
    bpy.ops.mesh.primitive_plane_add(size=9, location=(0, y, 0), rotation=(math.pi / 2, 0, 0))
    e = bpy.context.object
    e.data.materials.append(mat("end", deep, rough=0.5, emit=glow, strength=0.55))
    objs.append(e)
    for k in range(n):
        yy = z0 + dz * k + dz * 0.62
        f = (D + yy) / D
        g = (0.35, 0.75, 1.3, 1.6)[k]
        area((0, yy, 1.25), (0, yy, 0), 1.6 + wide, 9 * g, glow, size_y=0.25)
        area((0, yy, -1.25), (0, yy, 0), 1.6 + wide, 3 * g, glow, size_y=0.25)
    return group(objs, "room")


def studio(rim="#ffffff", key=60, front=16):
    area((-2.0, -2.4, 2.9), (0, 0, 0.1), 1.9, key * 2.1, size_y=1.3)  # key, upper left
    area((2.6, -0.5, 0.9), (0, 0, 0), 0.45, 60, rim, size_y=2.6)  # rim strip right
    area((-2.5, 0.3, -0.1), (0, 0, 0), 0.4, 34, rim, size_y=2.6)  # rim strip left
    a = area((0.4, -4.6, 0.3), (0, 0, 0), 3.4, front * 1.9, size_y=2.4)
    a.visible_glossy = False
    area((0, -1.9, 3.4), (0, 0, 0), 3.2, 20, size_y=0.35)  # long thin top light, for the gloss line
