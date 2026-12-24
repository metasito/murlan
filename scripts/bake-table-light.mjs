// Bakes the light that says whose turn it is into assets/images/table/: one per cloth, in the cloth's own light.
//
//   node scripts/bake-table-light.mjs
import { createRequire } from "node:module";
import { writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { FeltGradients, over, TableLook } from "../lib/tokens.ts";

const OUT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "assets", "images", "table");
const skiaRequire = createRequire(createRequire(import.meta.url).resolve("@shopify/react-native-skia/package.json"));
const CK = await skiaRequire("canvaskit-wasm/bin/full/canvaskit.js")({ locateFile: (f) => skiaRequire.resolve(`canvaskit-wasm/bin/full/${f}`) });

/** `warm` is how much of the middle is lamp white and not cloth, `strength` its opacity, `narrow` how fast it falls. Half the size it is drawn at: it is all blur. */
const LIGHTS = {
  turn: { w: 230, h: 180, warm: 0.42, strength: 0.72, narrow: 4.5 },
  hand: { w: 272, h: 88, warm: 0.55, strength: 0.9, narrow: 2.6 },
};
const STOPS = 16;

const rgba = (hex, a) => CK.Color(...[1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)), a);

for (const [felt, [lit]] of Object.entries(FeltGradients)) {
  for (const [name, { w, h, warm, strength, narrow }] of Object.entries(LIGHTS)) {
    const at = Array.from({ length: STOPS + 1 }, (_, i) => i / STOPS);
    // A bell, brought to nothing at the picture's edge, so no ring shows where it ends.
    const fall = at.map((t) => Math.exp(-narrow * t * t) * (1 - t * t));
    const colors = fall.map((f) => rgba(over(lit, TableLook.lamp, warm * f), strength * f));
    const surface = CK.MakeSurface(w, h);
    const canvas = surface.getCanvas();
    canvas.clear(CK.TRANSPARENT);
    canvas.scale(w / 2, h / 2);
    const paint = new CK.Paint();
    paint.setShader(CK.Shader.MakeRadialGradient([1, 1], 1, colors, at, CK.TileMode.Clamp));
    canvas.drawRect(CK.XYWHRect(0, 0, 2, 2), paint);
    const image = surface.makeImageSnapshot();
    writeFileSync(path.join(OUT, `light_${name}_${felt}.webp`), image.encodeToBytes(CK.ImageFormat.WEBP, 90));
    image.delete();
    surface.delete();
  }
}
