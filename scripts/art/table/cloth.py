"""cloth.py <piece> <light> <out> [suit] [sunk]: the table seen from above, once for all cloths, for finish.py: every cloth and
floor in one grey, whose light finish.py gives each cloth's own colour. <light>: `ground` the soft light it always stands in;
`left`, `top` and `hand` one lamp alone, at that seat (the right one is the left's mirrored); `mask` cloth, floor and metal in
red, green and blue. <out>/<piece>_<light>.npy is linear light. [suit] is carved into the cloth, a spade if not said, and `none`
leaves it plain; [sunk] is how deep, in the scene's own units (`SUNK`), 50 of the picture's to one. Every other measure is in
the picture's, 1000 by 880.

    for p in table head; do for l in ground mask; do python cloth.py $p $l /tmp/tables; done; done
    for l in mask ground left top hand; do python cloth.py light $l /tmp/tables; done
    for r in rim_left:left rim_top:top rim_hand:hand; do for l in mask ground ${r#*:}; do python cloth.py ${r%:*} $l /tmp/tables; done; done
    python finish.py /tmp/tables ../../../assets/images/table && node ../../bake-table-light.mjs"""
import math
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "cards"))
import bpy
import numpy as np
from mathutils import Matrix, Vector
from shapely import affinity
from shapely.geometry import Polygon
from studio import SUITS

GREY = "#BCBCBC"
# Pixels to a unit, the piece of the picture, and the samples its ground light takes; a lamp's shade is softer and takes four times as many.
PIECES = {
    "table": (4, (60, 20, 940, 620), 12), "head": (8, (280, 88, 720, 440), 8), "light": (2, (0, 0, 1000, 880), 16),
    "rim_left": (4, (204, 120, 324, 440), 24), "rim_top": (4, (320, 120, 680, 160), 24), "rim_hand": (4, (204, 220, 244, 640), 24),
}
#: Where each lamp hangs and what it points at, its two sides and its power: over the seat, low, so that the rim shades the cloth beside it and the carved suit shows its walls.
LAMPS = {
    "left": ((-6.5, -2.6, .85), (-.6, 0, -.9), 1.5, 1.5, 230), "top": ((0, -2.6, 3.4), (0, 0, -.4), 1.5, 1.5, 230),
    "hand": ((0, -2.4, -3.9), (0, 0, .2), 5, .9, 260),
}
W, H = 1000, 880
TOP = -60
UNIT = 50
HEAD, FOOT = -2.54, 22
#: How high the cloth's face lies, the way to the camera being down, and how far under it the carved suit's.
FACE, SUNK = -.05, .215
SUIT_TALL = 3.9
SPADE = [(-.6, -3.6, -4.6, -.6, -4.6, 1.6), (-4.6, 3.2, -3.4, 4, -2.4, 4), (-1.4, 4, -.7, 3.5, -.3, 2.8), (-.5, 3.9, -1.3, 4.6, -2.2, 5), (2.2, 5),
         (1.3, 4.6, .5, 3.9, .3, 2.8), (.7, 3.5, 1.4, 4, 2.4, 4), (3.4, 4, 4.6, 3.2, 4.6, 1.6), (4.6, -.6, .6, -3.6, 0, -4.9)]


def linear(h):
    c = [int(h[i : i + 2], 16) / 255 for i in (1, 3, 5)]
    return tuple(x / 12.92 if x <= .04045 else ((x + .055) / 1.055) ** 2.4 for x in c) + (1,)


def outline(start, segs, n=24):
    pts, p = [], start
    for s in segs:
        if len(s) == 2:
            pts.append(p)
            p = s
            continue
        c = [(s[i], s[i + 1]) for i in (0, 2, 4)]
        pts += [tuple((1 - t) ** 3 * a + 3 * (1 - t) ** 2 * t * b + 3 * (1 - t) * t * t * d + t ** 3 * e for a, b, d, e in zip(p, *c)) for t in [k / n for k in range(n)]]
        p = c[2]
    return Polygon(pts).buffer(0)


def rounded(p, r):
    return p.buffer(-r, quad_segs=16).buffer(2 * r, quad_segs=16).buffer(-r, quad_segs=16)


def table(grow):
    w, h, r = 11.52 + 2 * grow, FOOT - HEAD + 2 * grow, 2.3 + grow
    box = Polygon([(-w / 2 + r, -h / 2 + r), (w / 2 - r, -h / 2 + r), (w / 2 - r, h / 2 - r), (-w / 2 + r, h / 2 - r)])
    return affinity.translate(box.buffer(r, quad_segs=40), 0, (HEAD + FOOT) / 2)


def material(name, colour, rough, metal=0, coat=0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    i = m.node_tree.nodes["Principled BSDF"].inputs
    for key, v in {"Base Color": linear(colour), "Roughness": rough, "Metallic": metal, "Coat Weight": coat, "Coat Roughness": .04, "IOR": 1.5}.items():
        i[key].default_value = v
    return m


def felt(name, colour):
    m = material(name, colour, .82)
    t = m.node_tree
    b = t.nodes["Principled BSDF"]
    for key, v in {"Sheen Weight": .35, "Sheen Roughness": .4}.items():
        b.inputs[key].default_value = v
    noise, at, bump = [t.nodes.new(f"ShaderNode{n}") for n in ("TexNoise", "TexCoord", "Bump")]
    noise.inputs["Scale"].default_value, noise.inputs["Detail"].default_value = 55, 3
    bump.inputs["Strength"].default_value, bump.inputs["Distance"].default_value = .35, .02
    t.links.new(at.outputs["Object"], noise.inputs["Vector"])
    t.links.new(noise.outputs["Fac"], bump.inputs["Height"])
    t.links.new(bump.outputs["Normal"], b.inputs["Normal"])
    return m


def flat(name, colour):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    t = m.node_tree
    glow = t.nodes.new("ShaderNodeEmission")
    glow.inputs["Color"].default_value = (*colour, 1)
    t.links.new(glow.outputs[0], t.nodes["Material Output"].inputs[0])
    return m


def solid(poly, depth, bevel, m, y, step, res):
    """An outline given its depth and rounded edges, standing upright at `y`."""
    curve = bpy.data.curves.new("s", "CURVE")
    curve.dimensions, curve.fill_mode = "2D", "BOTH"
    shrunk = poly.buffer(-bevel, quad_segs=16)
    for part in getattr(shrunk, "geoms", [shrunk]):
        for ring in [part.exterior, *part.interiors]:
            n = max(24, int(ring.length / step))
            line = curve.splines.new("POLY")
            line.points.add(n - 1)
            line.use_cyclic_u = True
            for k in range(n):
                px, py = ring.interpolate(k / n, normalized=True).coords[0]
                line.points[k].co = (px, -py, 0, 1)
    curve.extrude, curve.bevel_depth, curve.bevel_resolution = max(0, depth / 2 - bevel), bevel, res
    link = bpy.context.scene.collection.objects.link
    drawn = bpy.data.objects.new("s", curve)
    link(drawn)
    mesh = bpy.data.meshes.new_from_object(drawn.evaluated_get(bpy.context.evaluated_depsgraph_get()))
    bpy.data.objects.remove(drawn)
    mesh.transform(Matrix.Rotation(math.pi / 2, 4, "X"))
    mesh.materials.clear()
    mesh.materials.append(m)
    for p in mesh.polygons:
        p.use_smooth = True
    mesh.set_sharp_from_angle(angle=math.radians(32))
    o = bpy.data.objects.new("solid", mesh)
    o.location = (0, y, 0)
    link(o)


def signed(suit):
    """The table's sign in its place on the cloth."""
    if suit == "none":
        return Polygon()
    p = outline((0, -4.9), SPADE) if suit == "spade" else SUITS[suit]
    a, b, c, d = p.bounds
    k = SUIT_TALL / (d - b)
    p = affinity.scale(p, k, k, origin=((a + c) / 2, (b + d) / 2))
    return affinity.translate(rounded(affinity.translate(p, -(a + c) / 2, -(b + d) / 2), .05), 0, (204 - 195) / UNIT)


def carved(suit, sunk, top):
    """The cloth, with `suit` let into it."""
    solid(table(-.20).difference(suit), .5, .045, top, FACE + .25, .04, 8)
    if not suit.is_empty:
        solid(suit.buffer(.05), .3, .0, top, FACE + sunk + .15, .04, 2)


def lamp(at, to, size, power, colour="#FFFFFF", deep=None):
    light = bpy.data.lights.new("l", "AREA")
    light.energy, light.color, light.shape, light.size, light.size_y = power, linear(colour)[:3], "RECTANGLE", size, deep or size
    o = bpy.data.objects.new("l", light)
    o.location = at
    o.rotation_euler = (Vector(to) - Vector(at)).to_track_quat("-Z", "Y").to_euler()
    o.visible_camera = False
    bpy.context.scene.collection.objects.link(o)


def render(piece, light, out, suit="spade", sunk=SUNK):
    px, (x0, y0, x1, y1), samples = PIECES[piece]
    mask, lit = light == "mask", light in LAMPS
    bpy.ops.wm.read_factory_settings(use_empty=True)
    s = bpy.context.scene
    s.render.engine = "CYCLES"
    s.cycles.samples, s.cycles.use_adaptive_sampling, s.cycles.use_denoising = 32 if mask else samples * (4 if lit else 1), False, not mask
    s.cycles.max_bounces, s.cycles.sample_clamp_indirect = 4, 6
    s.world = bpy.data.worlds.new("w")
    s.world.use_nodes = True
    sky = s.world.node_tree.nodes["Background"].inputs
    sky[0].default_value, sky[1].default_value = (.3, .3, .3, 1), .35 if light == "ground" else 0

    camera = bpy.data.objects.new("c", bpy.data.cameras.new("c"))
    s.collection.objects.link(camera)
    s.camera = camera
    camera.location, camera.rotation_euler = (0, -40, 0), (math.pi / 2, 0, 0)
    camera.data.sensor_fit, camera.data.angle = "HORIZONTAL", 2 * math.atan(W / UNIT / 2 / 40)
    camera.data.shift_y = -(TOP + H / 2 - 195) / W
    r = s.render
    r.resolution_x, r.resolution_y = W * px, H * px
    r.use_border = r.use_crop_to_border = True
    r.border_min_x, r.border_max_x, r.border_min_y, r.border_max_y = x0 / W, x1 / W, 1 - y1 / H, 1 - y0 / H

    if mask:
        floor, top, steel = flat("floor", (0, 1, 0)), flat("cloth", (1, 0, 0)), flat("metal", (0, 0, 1))
        lip = steel
    else:
        floor, top = material("floor", GREY, .9), felt("cloth", GREY)
        steel, lip = material("rim", "#46464B", .22, 1, .4), material("lip", "#A9A9AF", .18, 1)
    bpy.ops.mesh.primitive_plane_add(size=80, location=(0, 2.2, 0), rotation=(math.pi / 2, 0, 0))
    bpy.context.object.data.materials.append(floor)
    solid(table(0).difference(table(-.27)), 1.1, .11, steel, -.10, .05, 8)
    solid(table(-.25).difference(table(-.30)), .4, .015, lip, -.02, .05, 4)
    carved(signed(suit), float(sunk), top)
    if light == "ground":
        lamp((-1.5, -14, 6), (0, 0, 0), 12, 620)
        lamp((0, -9, 3), (0, 0, .3), 3.2, 90)
    if lit:
        at, to, size, deep, power = LAMPS[light]
        lamp(at, to, size, power, deep=deep)
    r.image_settings.file_format, r.image_settings.color_mode, r.image_settings.color_depth = "OPEN_EXR", "RGB", "32"
    r.filepath = f"{out}/{piece}_{light}.exr"
    bpy.ops.render.render(write_still=True)
    drawn = bpy.data.images.load(r.filepath)
    drawn.colorspace_settings.name = "Non-Color"
    w, h = drawn.size
    a = np.empty(w * h * drawn.channels, "f4")
    drawn.pixels.foreach_get(a)
    np.save(f"{out}/{piece}_{light}.npy", a.reshape(h, w, -1)[::-1, :, :3].astype("f2"))
    os.remove(r.filepath)


if __name__ == "__main__":
    render(*sys.argv[1:6])
