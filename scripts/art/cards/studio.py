"""The card studio: outlines, solids, enamel and light for crowned.py. X right, Z up, the camera at -Y."""
import math

import bpy
from mathutils import Matrix, Vector
from shapely import affinity
from shapely.geometry import Point, Polygon
from shapely.ops import unary_union

INK = "#17171C"
IVORY = "#F4F1EC"
#: The suits' enamel, by the colour a deck prints them in.
ENAMEL = {"red": "#CC0A26", "black": "#1B1C22", "blue": "#0F55C8", "green": "#1C8A3A"}
CAMERA = 5.2


# ─── Outlines, y down, as components/cardFaceModel.ts draws the suits ─────────

def bez(p0, p1, p2, p3, n=24):
    return [tuple((1 - t) ** 3 * a + 3 * (1 - t) ** 2 * t * b + 3 * (1 - t) * t * t * c + t ** 3 * d
                  for a, b, c, d in zip(p0, p1, p2, p3)) for t in [k / n for k in range(n)]]


def path(start, segs):
    pts, p = [], start
    for s in segs:
        if len(s) == 2:
            pts.append(p)
            p = s
        else:
            c = [(s[i], s[i + 1]) for i in (0, 2, 4)]
            pts += bez(p, *c)
            p = c[2]
    return Polygon(pts).buffer(0)


STEM = path((-.8, .6), [(-.8, 3.2, -1.2, 4.4, -2.3, 5.0), (2.3, 5.0), (1.2, 4.4, .8, 3.2, .8, .6), (-.8, .6)])
LOBE = 2.4
SUITS = {
    "heart": path((0, 4.7), [(-1.7, 2.5, -4.7, .5, -4.7, -1.8), (-4.7, -3.8, -3.3, -4.8, -2.1, -4.8), (-.9, -4.8, -.2, -3.9, 0, -3.1),
                             (.2, -3.9, .9, -4.8, 2.1, -4.8), (3.3, -4.8, 4.7, -3.8, 4.7, -1.8), (4.7, .5, 1.7, 2.5, 0, 4.7)]),
    "diamond": Polygon([(0, -4.7), (4.2, 0), (0, 4.7), (-4.2, 0)]),
    "spade": path((0, -4.9), [(-.6, -3.6, -4.6, -.6, -4.6, 1.6), (-4.6, 3.2, -3.4, 4, -2.4, 4), (-1.4, 4, -.7, 3.5, -.3, 2.8), (.3, 2.8),
                              (.7, 3.5, 1.4, 4, 2.4, 4), (3.4, 4, 4.6, 3.2, 4.6, 1.6), (4.6, -.6, .6, -3.6, 0, -4.9)]).union(STEM),
    "club": unary_union([Point(0, -2.4).buffer(LOBE, 64), Point(-2.6, 1.25).buffer(LOBE, 64), Point(2.6, 1.25).buffer(LOBE, 64),
                         Polygon([(-1.4, -1.4), (1.4, -1.4), (1.2, 1.8), (-1.2, 1.8)]), STEM]),
    "star": Polygon([(r * math.sin(math.pi * i / 5), -r * math.cos(math.pi * i / 5)) for i in range(10) for r in [5.2 if i % 2 == 0 else 2.75]]),
}


def suit_outline(kind, k):
    p = affinity.scale(SUITS[kind], k, k, origin=(0, 0))
    r = (.5 if kind == "star" else .2) * k
    return p.buffer(-r, quad_segs=16).buffer(2 * r, quad_segs=16).buffer(-r, quad_segs=16)


# ─── Scene ────────────────────────────────────────────────────────────────────

def srgb(h):
    c = [int(h[i:i + 2], 16) / 255 for i in (1, 3, 5)]
    return tuple((x / 12.92 if x <= .04045 else ((x + .055) / 1.055) ** 2.4) for x in c) + (1,)


def area(loc, to, size, power, size_y=None, glossy=True):
    data = bpy.data.lights.new("l", "AREA")
    data.energy, data.shape, data.size, data.size_y = power, "RECTANGLE", size, size_y or size
    o = bpy.data.objects.new("l", data)
    o.location = loc
    o.rotation_euler = (Vector(to) - Vector(loc)).to_track_quat("-Z", "Y").to_euler()
    link(o)
    o.visible_camera, o.visible_glossy = False, glossy


def scene(w, h, z, px, samples, threads):
    """A frame `w` by `h` units round height `z`, lit as the table's cards are: from above and a little to the left."""
    bpy.ops.wm.read_factory_settings(use_empty=True)
    s = bpy.context.scene
    s.render.engine, s.cycles.device = "CYCLES", "CPU"
    s.cycles.samples, s.cycles.use_denoising, s.cycles.max_bounces, s.cycles.sample_clamp_indirect = samples, True, 6, 6
    s.render.threads_mode, s.render.threads = "FIXED", threads
    s.render.film_transparent, s.view_settings.view_transform = True, "Khronos PBR Neutral"
    s.render.image_settings.file_format, s.render.image_settings.color_mode = "PNG", "RGBA"
    s.render.resolution_x, s.render.resolution_y = px, round(px * h / w)
    c = bpy.data.cameras.new("c")
    s.camera = bpy.data.objects.new("c", c)
    s.camera.location, s.camera.rotation_euler = (0, -CAMERA, z), (math.pi / 2, 0, 0)
    c.sensor_fit, c.angle = "HORIZONTAL", 2 * math.atan(w / 2 / CAMERA)
    link(s.camera)
    # A soft grey sky with a bright band: metal and enamel need something to mirror.
    s.world = bpy.data.worlds.new("w")
    s.world.use_nodes = True
    n = s.world.node_tree
    at, xyz, span, ramp = (n.nodes.new(f"ShaderNode{k}") for k in ("TexCoord", "SeparateXYZ", "MapRange", "ValToRGB"))
    span.inputs["From Min"].default_value = -1
    for a, b in ((at.outputs["Generated"], xyz.inputs[0]), (xyz.outputs[2], span.inputs["Value"]), (span.outputs[0], ramp.inputs[0]),
                 (ramp.outputs[0], n.nodes["Background"].inputs[0])):
        n.links.new(a, b)
    e = ramp.color_ramp.elements
    e[0].position, e[0].color, e[1].position, e[1].color = .25, (.07, .065, .07, 1), 1, (.6, .6, .65, 1)
    for p, v in ((.40, .24), (.50, .62), (.60, .80), (.72, .40)):
        e.new(p).color = (v, v, v * 1.03, 1)
    area((-2.0, -2.4, 2.9), (0, 0, .1), 1.9, 139, 1.3)
    area((2.6, -.5, .9), (0, 0, 0), .45, 60, 2.6)
    area((-2.5, .3, -.1), (0, 0, 0), .4, 40, 2.6)
    area((.4, -4.6, .3), (0, 0, 0), 3.4, 56, 2.4, glossy=False)
    area((0, -1.9, 3.4), (0, 0, 0), 3.2, 20, .35)
    return s


def mat(name, color, rough=.3, metal=0, coat=0, coat_rough=.06):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    i = m.node_tree.nodes["Principled BSDF"].inputs
    i["Base Color"].default_value, i["Roughness"].default_value, i["Metallic"].default_value = srgb(color), rough, metal
    i["Coat Weight"].default_value, i["Coat Roughness"].default_value = coat, coat_rough
    return m


# ─── Pieces ───────────────────────────────────────────────────────────────────

def link(o, m=None):
    bpy.context.scene.collection.objects.link(o)
    if m:
        o.data.materials.clear()
        o.data.materials.append(m)
    return o


def smooth(o):
    for p in o.data.polygons:
        p.use_smooth = True


def baked(o):
    """The object with its modifiers and transform made into its mesh."""
    bpy.context.view_layer.objects.active = o
    for x in bpy.context.selected_objects:
        x.select_set(False)
    o.select_set(True)
    bpy.ops.object.convert(target="MESH")
    return bpy.context.object


def meshed(curve, m):
    bpy.context.view_layer.update()
    me = bpy.data.meshes.new_from_object(curve.evaluated_get(bpy.context.evaluated_depsgraph_get()))
    bpy.data.objects.remove(curve)
    o = link(bpy.data.objects.new("o", me), m)
    smooth(o)
    return o


def solid(poly, depth, bev, m, step=.008, res=6):
    """An outline given a thickness along Y, its edges rounded by `bev`."""
    cu = bpy.data.curves.new("s", "CURVE")
    cu.dimensions, cu.fill_mode = "2D", "BOTH"
    inner = poly.buffer(-bev, quad_segs=16)
    for part in [inner] if inner.geom_type == "Polygon" else inner.geoms:
        for ring in [part.exterior, *part.interiors]:
            pts = ring.segmentize(step).coords[:-1]
            sp = cu.splines.new("POLY")
            sp.points.add(len(pts) - 1)
            sp.use_cyclic_u = True
            for k, (x, y) in enumerate(pts):
                sp.points[k].co = (x, -y, 0, 1)
    cu.extrude, cu.bevel_depth, cu.bevel_resolution = max(0, depth / 2 - bev), bev, res
    o = meshed(link(bpy.data.objects.new("s", cu)), m)
    o.data.transform(Matrix.Rotation(math.pi / 2, 4, "X"))
    o.data.set_sharp_from_angle(angle=math.radians(32))
    return o


def tube(pts, radii, m):
    cu = bpy.data.curves.new("t", "CURVE")
    cu.dimensions, cu.bevel_depth, cu.bevel_resolution, cu.resolution_u, cu.use_fill_caps = "3D", 1, 16, 24, True
    sp = cu.splines.new("BEZIER")
    sp.bezier_points.add(len(pts) - 1)
    for b, p, r in zip(sp.bezier_points, pts, radii):
        b.co, b.radius, b.handle_left_type, b.handle_right_type = p, r, "AUTO", "AUTO"
    return meshed(link(bpy.data.objects.new("t", cu)), m)


def ball(loc, r, m):
    """`r` one radius, or one for each axis."""
    bpy.ops.mesh.primitive_uv_sphere_add(segments=64, ring_count=32, radius=1, location=loc)
    o = bpy.context.object
    o.scale = r if isinstance(r, tuple) else (r,) * 3
    o.data.materials.append(m)
    smooth(o)
    return o


def blob(loc, r, m, ry=0):
    o = ball((0, 0, 0), r, m)
    o.rotation_euler, o.location = (0, math.radians(ry), 0), loc
    return baked(o)


def fused(parts, m, voxel=.0075, rounds=10):
    """Several pieces as one skin, softened where they meet."""
    for x in bpy.context.selected_objects:
        x.select_set(False)
    for o in parts:
        o.select_set(True)
    bpy.context.view_layer.objects.active = parts[0]
    if len(parts) > 1:
        bpy.ops.object.join()
    o = bpy.context.object
    r = o.modifiers.new("r", "REMESH")
    r.mode, r.voxel_size, r.use_smooth_shade = "VOXEL", voxel, True
    s = o.modifiers.new("s", "SMOOTH")
    s.factor, s.iterations = .5, rounds
    o = baked(o)
    o.data.materials.clear()
    o.data.materials.append(m)
    smooth(o)
    return o


def group(parts):
    e = link(bpy.data.objects.new("g", None))
    for o in parts:
        o.parent = e
    return e


# ─── What stands on a ring round the head. Angle 0 faces us. ──────────────────

FLAT = .96


def on_ring(r, a, z):
    return (r * math.sin(a), -r * FLAT * math.cos(a), z)


def wall(radius, foot, top, m, thick, rows=36, n=360):
    """`radius(t)` from its foot (0) to its top (1), whose height at each angle is `top(a)`."""
    me = bpy.data.meshes.new("w")
    verts, faces = [], []
    for j in range(rows + 1):
        t = j / rows
        for i in range(n):
            a = 2 * math.pi * i / n
            verts.append(on_ring(radius(t), a, foot + t * (top(a) - foot)))
    for j in range(rows):
        for i in range(n):
            k = (i + 1) % n
            faces.append((j * n + i, j * n + k, (j + 1) * n + k, (j + 1) * n + i))
    me.from_pydata(verts, [], faces)
    o = link(bpy.data.objects.new("w", me), m)
    d = o.modifiers.new("d", "SOLIDIFY")
    d.thickness, d.offset = thick, 0
    return fused([baked(o)], m, .006, 8)


def band(r, z, h, thick, m, bev=.012, tilt=0):
    oval = lambda k: Polygon([(k * r * math.cos(t), k * r * FLAT * math.sin(t)) for t in [2 * math.pi * i / 160 for i in range(160)]])
    b = solid(oval(1 + thick / r).difference(oval(1 - .05 / r)), h, bev, m, step=.012)
    b.data.transform(Matrix.Rotation(-math.pi / 2, 4, "X"))
    b.location, b.rotation_euler = (0, 0, z), (math.radians(tilt), 0, 0)
    return b


def facing(o, r, a, z, lean=0):
    """Stands `o` on the ring, looking out."""
    o.matrix_world = Matrix.Translation(on_ring(r, a, z)) @ Matrix.Rotation(a, 4, "Z") @ Matrix.Rotation(math.radians(lean), 4, "X")
    return o
