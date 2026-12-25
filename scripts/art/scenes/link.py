"""The enamel chain link that joins the room code's tiles."""
import math

import bpy

SIZE = (256, 158)
VARIANTS = {"link_pink": (0.86, 0.0, 0.13, 1), "link_white": (0.86, 0.85, 0.82, 1)}

STRAIGHT, BEND, THICK = 0.92, 0.72, 0.33


def build(colour):
    outline = [(STRAIGHT * s + BEND * math.cos(a), BEND * math.sin(a)) for s, start in ((1, -90), (-1, 90)) for a in (math.radians(start + 180 * i / 24) for i in range(25))]
    curve = bpy.data.curves.new("link", "CURVE")
    curve.dimensions, curve.bevel_depth, curve.bevel_resolution = "3D", THICK, 24
    line = curve.splines.new("POLY")
    line.points.add(len(outline) - 1)
    for point, (x, y) in zip(line.points, outline):
        point.co = (x, y, 0, 1)
    line.use_cyclic_u = line.use_smooth = True

    enamel = bpy.data.materials.new("enamel")
    enamel.use_nodes = True
    shader = enamel.node_tree.nodes["Principled BSDF"].inputs
    shader["Base Color"].default_value = colour
    shader["Roughness"].default_value = 0.22
    shader["Coat Weight"].default_value = 1.0
    shader["Coat Roughness"].default_value = 0.05
    curve.materials.append(enamel)
    bpy.context.scene.collection.objects.link(bpy.data.objects.new("link", curve))
