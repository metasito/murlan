# /// script
# requires-python = "==3.13.*"
# dependencies = ["bpy==5.3.1", "pillow==12.0.0"]
# ///
"""Renders a scene in scripts/art/scenes/ to a transparent WebP: `npm run art -- link`.

uv fetches Python and Blender (as the bpy module) on the first run; nothing is installed by hand.
A scene file has VARIANTS, a dict of output name to settings; SIZE, in pixels; and build(settings),
which adds the objects. Light, camera and film are this file's, so every piece of art shares them.
"""
import argparse
import importlib.util
import math
import sys
import tempfile
from pathlib import Path

import bpy
from PIL import Image

HERE = Path(__file__).parent
SCENES = sorted(p.stem for p in (HERE / "scenes").glob("*.py"))


def stage(width, height, samples):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = samples
    scene.cycles.seed = 0
    scene.render.film_transparent = True
    scene.view_settings.view_transform = "Standard"
    scene.render.resolution_x, scene.render.resolution_y = width * 2, height * 2

    world = bpy.data.worlds.new("room")
    world.use_nodes = True
    world.node_tree.nodes["Background"].inputs["Color"].default_value = (0.9, 0.88, 0.86, 1)
    world.node_tree.nodes["Background"].inputs["Strength"].default_value = 0.36
    scene.world = world

    for name, at, size, watts in (("key", (-1.5, 4, 6), 3.0, 340), ("rim", (4, -1.5, 3), 1.2, 60)):
        light = bpy.data.lights.new(name, "AREA")
        light.size, light.energy = size, watts
        lamp = bpy.data.objects.new(name, light)
        lamp.location = at
        aim = lamp.constraints.new("TRACK_TO")
        aim.target = bpy.data.objects.get("centre") or bpy.data.objects.new("centre", None)
        scene.collection.objects.link(lamp)

    camera = bpy.data.objects.new("camera", bpy.data.cameras.new("camera"))
    camera.data.type = "ORTHO"
    camera.data.ortho_scale = 4.5
    camera.location = (0, -1.2, 8)
    camera.rotation_euler = (math.atan2(1.2, 8), 0, 0)
    scene.collection.objects.link(camera)
    scene.camera = camera
    return scene


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("scene", choices=SCENES)
    parser.add_argument("--out", type=Path, default=Path("dist/art"), help="folder for the pictures (default: dist/art)")
    parser.add_argument("--samples", type=int, default=64)
    args = parser.parse_args()

    spec = importlib.util.spec_from_file_location(args.scene, HERE / "scenes" / f"{args.scene}.py")
    art = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(art)
    args.out.mkdir(parents=True, exist_ok=True)

    for name, settings in art.VARIANTS.items():
        scene = stage(*art.SIZE, args.samples)
        art.build(settings)
        with tempfile.TemporaryDirectory() as tmp:
            scene.render.filepath = str(Path(tmp) / "shot.png")
            bpy.ops.render.render(write_still=True)
            shot = Image.open(scene.render.filepath).convert("RGBA").resize(art.SIZE, Image.Resampling.LANCZOS)
        if shot.getchannel("A").getextrema()[1] == 0:
            sys.exit(f"{name}: the picture is empty; the scene is out of the camera's view")
        target = args.out / f"{name}.webp"
        shot.save(target, quality=90, method=6)
        print(f"{target} {shot.width}x{shot.height} {target.stat().st_size} bytes")


main()
