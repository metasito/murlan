"""Raises the marks of a card's face as drops of lacquer on white paper and lights them.

    node lacquer.mjs /tmp/marks.png && python lacquer.py /tmp/marks.png lacquer.webp glint.webp      SAMPLES=8 for a draft

Written as two grey pictures, one over the other: how much light the paper and the lacquer's body keep, 1 where the paper
lies open, and what the lacquer mirrors. scripts/bake-card-art.mjs gives them their colours. On the second sheet, one over the
other too, is what it mirrors of the viewer's own lamp as that comes up: along the edges to its left, and, once it has passed, to its right.
"""
import os
import sys

import bpy
import numpy as np
from mathutils import Vector
from PIL import Image

SAMPLES, THREADS = (int(os.environ.get(k, v)) for k, v in (("SAMPLES", 96), ("THREADS", 2)))
#: lacquer.mjs's SHEET.
PX = 11
#: How far a drop stands up for the breadth of its mark, and the softness of its foot, in units of a face's 64.
RISE, FOOT = .62, .15
#: Each lamp: where, in units from the middle of the sheet, how large and how bright. All far off, or the sheet's ends would be lit from elsewhere.
BODY = [((-3200, 3400, 4300), 1500, 1.0)]
SHINE = [((-2300, 2500, 4600), 3400, 1.0), ((3000, -3300, 2900), 1300, .22)]
WORLD = .55
#: The passing lamp, low and narrow, so that only the steep rim of a drop finds it, and how smooth it finds that.
PASSING = [[((-3900, 1500, 1900), 1300, 1.0)], [((3900, 1900, 1900), 1300, 1.0)]]
SMOOTH = .22


def swell(mark):
    """A soap film's height over the mark under pressure; its root stands up at the rim."""
    f = np.zeros_like(mark)
    for _ in range(4200):
        f = mark * .25 * (np.roll(f, 1, 0) + np.roll(f, -1, 0) + np.roll(f, 1, 1) + np.roll(f, -1, 1) + 1 / PX ** 2)
    return np.sqrt(np.maximum(f, 0) + .02) - .02 ** .5


def soft(a, units):
    n = int(3 * units * PX) + 1
    k = np.exp(-.5 * (np.arange(-n, n + 1) / (units * PX)) ** 2)
    k /= k.sum()
    for axis in (0, 1):
        a = np.apply_along_axis(np.convolve, axis, a, k, "same")
    return a


def lit(z, lamps, world, paper, mirror, rough=.26):
    """The sheet under those lamps, in linear light."""
    bpy.ops.wm.read_factory_settings(use_empty=True)
    s = bpy.context.scene
    h, w = z.shape
    y, x = np.mgrid[0:h, 0:w] / PX
    x, y = x - w / PX / 2, h / PX / 2 - y
    mesh = bpy.data.meshes.new("sheet")
    mesh.vertices.add(w * h)
    mesh.vertices.foreach_set("co", np.stack([x, y, z], 2).astype(np.float32).ravel())
    at = (np.arange(h - 1)[:, None] * w + np.arange(w - 1)[None]).ravel()
    quads = np.stack([at, at + w, at + w + 1, at + 1], 1).astype(np.int32)
    mesh.loops.add(quads.size)
    mesh.loops.foreach_set("vertex_index", quads.ravel())
    mesh.polygons.add(len(quads))
    mesh.polygons.foreach_set("loop_start", np.arange(len(quads), dtype=np.int32) * 4)
    mesh.polygons.foreach_set("use_smooth", np.ones(len(quads), bool))
    mesh.update(calc_edges=True)
    s.collection.objects.link(bpy.data.objects.new("sheet", mesh))
    m = bpy.data.materials.new("sheet")
    m.use_nodes = True
    b = m.node_tree.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = (paper, paper, paper, 1)
    b.inputs["Specular IOR Level"].default_value = mirror
    b.inputs["Roughness"].default_value = rough
    mesh.materials.append(m)
    for place, size, power in lamps:
        d = bpy.data.lights.new("lamp", "AREA")
        d.shape, d.size, d.energy = "DISK", size, power * 4e8
        o = bpy.data.objects.new("lamp", d)
        o.location, o.rotation_euler = place, (-Vector(place)).to_track_quat("-Z", "Y").to_euler()
        s.collection.objects.link(o)
    s.world = bpy.data.worlds.new("world")
    s.world.use_nodes = True
    s.world.node_tree.nodes["Background"].inputs[1].default_value = world
    s.world.node_tree.nodes["Background"].inputs[0].default_value = (1, 1, 1, 1)
    c = bpy.data.cameras.new("camera")
    c.type, c.ortho_scale, c.clip_end = "ORTHO", max(w, h) / PX, 900
    s.camera = bpy.data.objects.new("camera", c)
    s.camera.location = (-.5 / PX, .5 / PX, 300)
    s.collection.objects.link(s.camera)
    r = s.render
    r.engine, r.resolution_x, r.resolution_y, r.threads_mode, r.threads = "CYCLES", w, h, "FIXED", THREADS
    r.image_settings.file_format, r.image_settings.color_depth = "OPEN_EXR", "32"
    s.view_settings.view_transform = "Raw"
    s.cycles.samples, s.cycles.use_denoising, s.cycles.max_bounces = SAMPLES, True, 3
    r.filepath = os.path.abspath(sys.argv[2]) + ".exr"
    bpy.ops.render.render(write_still=True)
    image = bpy.data.images.load(r.filepath)
    out = np.empty(len(image.pixels), np.float32)
    image.pixels.foreach_get(out)
    os.remove(r.filepath)
    return out.reshape(h, w, 4)[::-1, :, 1]


def tone(v):
    return np.where(v <= .0031308, v * 12.92, 1.055 * np.clip(v, 1e-9, None) ** (1 / 2.4) - .055)


def finished(marks, body, shine):
    """Flat paper is 1 to the last digit, or every face would show where its cells meet. The shine stays inside the mark: over its rim it would thin the stroke."""
    near = np.clip(soft(marks, .9) * 40, 0, 1)
    body = body / np.median(body[near == 0])
    inner = np.clip((soft(marks, .45) - .78) / .2, 0, 1)
    shine = np.maximum(shine - np.median(shine[marks > .9]), 0) / np.percentile(shine[inner > .9], 98.5)
    return np.clip(np.vstack([tone(1 + (np.minimum(body, 1) - 1) * near), tone((1 - np.exp(-1.4 * shine ** 1.25)) * inner)]), 0, 1)


def glinting(marks, shine):
    """An edge of light inside the mark, to nothing before its rim ends."""
    inner = np.clip((soft(marks, .12) - .5) / .3, 0, 1)
    shine = np.maximum(shine - np.median(shine[marks > .9]), 0) / np.percentile(shine[marks > .9], 98)
    return tone(1 - np.exp(-3.6 * shine)) * inner


if __name__ == "__main__":
    marks = np.asarray(Image.open(sys.argv[1]).convert("L"), float) / 255
    z = RISE * soft(swell(marks), FOOT)
    out = finished(marks, lit(z, BODY, WORLD, .8, 0), lit(z, SHINE, 0, 0, .8))
    Image.fromarray((out * 255).round().astype(np.uint8)).convert("RGB").save(sys.argv[2], quality=92, method=6)
    glints = np.clip(np.vstack([glinting(marks, lit(z, lamp, 0, 0, .8, SMOOTH)) for lamp in PASSING]), 0, 1)
    Image.fromarray((glints * 255).round().astype(np.uint8)).convert("RGB").save(sys.argv[3], quality=92, method=6)
