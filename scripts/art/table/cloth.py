"""cloth.py <render> <table|head> <out>: one cloth on its table seen from above, for finish.py. `head` is the piece the page
that chooses a cloth shows, at twice the pixels. Measures are the picture's own units, 1000 by 880.

    for c in verde2 blu2 bordeaux2 rosso petrolio notte; do for p in table head; do python cloth.py $c $p /tmp/tables; done; done
    python finish.py /tmp/tables ../../../assets/images/table/sharp"""
import math
import sys

import bpy
from mathutils import Matrix, Vector
from shapely import affinity
from shapely.geometry import Polygon

# The cloth, the floor under the table and the light on both.
CLOTHS = {
    "petrolio": ("#077C66", "#04493D", "#A4F0DE"), "rosso": ("#C42A04", "#780F02", "#FFB08A"), "blu2": ("#1240CE", "#0C1F86", "#8FB2FF"),
    "bordeaux2": ("#A41446", "#660A30", "#FFA9C6"), "verde2": ("#087A4C", "#06583C", "#9CF0C0"), "notte": ("#3F5470", "#152342", "#BFD2EE"),
}
PIECES = {"table": (4, (60, 20, 940, 620), 16), "head": (8, (280, 100, 720, 440), 8)}
W, H = 1000, 880
LEFT, TOP = -78, -60
UNIT = 50
HEAD, FOOT = -2.54, 22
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


def felt(name, colour, glow):
    m = material(name, colour, .82)
    t = m.node_tree
    b = t.nodes["Principled BSDF"]
    for key, v in {"Sheen Weight": .35, "Sheen Roughness": .4, "Sheen Tint": linear(glow)}.items():
        b.inputs[key].default_value = v
    noise, at, bump = [t.nodes.new(f"ShaderNode{n}") for n in ("TexNoise", "TexCoord", "Bump")]
    noise.inputs["Scale"].default_value, noise.inputs["Detail"].default_value = 55, 3
    bump.inputs["Strength"].default_value, bump.inputs["Distance"].default_value = .35, .02
    t.links.new(at.outputs["Object"], noise.inputs["Vector"])
    t.links.new(noise.outputs["Fac"], bump.inputs["Height"])
    t.links.new(bump.outputs["Normal"], b.inputs["Normal"])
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


def lamp(at, to, size, power, colour="#FFFFFF", deep=None):
    light = bpy.data.lights.new("l", "AREA")
    light.energy, light.color, light.shape, light.size, light.size_y = power, linear(colour)[:3], "RECTANGLE", size, deep or size
    o = bpy.data.objects.new("l", light)
    o.location = at
    o.rotation_euler = (Vector(to) - Vector(at)).to_track_quat("-Z", "Y").to_euler()
    o.visible_camera = False
    bpy.context.scene.collection.objects.link(o)


def render(cloth, piece, out):
    colour, floor, glow = CLOTHS[cloth]
    px, (x0, y0, x1, y1), samples = PIECES[piece]
    bpy.ops.wm.read_factory_settings(use_empty=True)
    s = bpy.context.scene
    s.render.engine = "CYCLES"
    s.cycles.samples, s.cycles.use_adaptive_sampling, s.cycles.use_denoising = samples, False, True
    s.cycles.max_bounces, s.cycles.sample_clamp_indirect = 4, 6
    s.view_settings.view_transform = "Standard"
    s.world = bpy.data.worlds.new("w")
    s.world.use_nodes = True
    sky = s.world.node_tree.nodes["Background"].inputs
    sky[0].default_value, sky[1].default_value = (.25, .27, .33, 1), .35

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

    steel, lip = material("rim", "#565A6C", .22, 1, .4), material("lip", "#A9AEC2", .18, 1)
    top, under = felt("felt", colour, glow), felt("felt2", colour, glow)
    bpy.ops.mesh.primitive_plane_add(size=80, location=(0, 2.2, 0), rotation=(math.pi / 2, 0, 0))
    bpy.context.object.data.materials.append(material("floor", floor, .9))
    suit = outline((0, -4.9), SPADE)
    a, b, c, d = suit.bounds
    k = 3.9 / (d - b)
    suit = affinity.scale(suit, k, k, origin=((a + c) / 2, (b + d) / 2))
    suit = affinity.translate(rounded(affinity.translate(suit, -(a + c) / 2, -(b + d) / 2), .05), 0, (204 - 195) / UNIT)
    solid(table(0).difference(table(-.27)), 1.1, .11, steel, -.10, .05, 8)
    solid(table(-.25).difference(table(-.30)), .4, .015, lip, -.02, .05, 4)
    solid(table(-.20).difference(suit), .5, .045, top, .20, .04, 8)
    solid(suit.buffer(.05), .3, .0, under, .315, .04, 2)
    solid(suit.difference(suit.buffer(-.045)), .1, .012, lip, .262, .03, 3)
    lamp((-7, -9, 9), (0, 0, 0), 5, 1000)
    lamp((0, -9, 1), (0, 0, .3), 3.2, 300)
    lamp((0, -3.2, 6.2), (0, 0, 2.4), 12, 120, glow, .6)
    r.filepath = f"{out}/cloth_{cloth}_{piece}.png"
    bpy.ops.render.render(write_still=True)


if __name__ == "__main__":
    render(*sys.argv[1:4])
