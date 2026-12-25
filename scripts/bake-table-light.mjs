// Bakes the table's lights into assets/images/table/, each once per cloth and in the cloth's own light: the two that
// say whose turn it is, and the carved suit's; and the piece of every table a cloth is chosen by.
//
//   node scripts/bake-table-light.mjs
import { createRequire } from "node:module";
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { FeltGradients, over, TableLook } from "../lib/tokens.ts";
import { suitMarksPath } from "../components/cardFaceModel.ts";
import { SUIT_GLOW } from "../components/table/clothRect.ts";
import { SAMPLE } from "../components/lookPlaces.ts";

const OUT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "assets", "images", "table");
const skiaRequire = createRequire(createRequire(import.meta.url).resolve("@shopify/react-native-skia/package.json"));
const CK = await skiaRequire("canvaskit-wasm/bin/full/canvaskit.js")({ locateFile: (f) => skiaRequire.resolve(`canvaskit-wasm/bin/full/${f}`) });

/** `warm` is how much of the middle is lamp white and not cloth, `strength` its opacity, `narrow` how fast it falls. Half the size it is drawn at: it is all blur. */
const LIGHTS = {
  turn: { w: 230, h: 180, warm: 0.42, strength: 0.72, narrow: 4.5 },
  hand: { w: 272, h: 88, warm: 0.55, strength: 0.9, narrow: 2.6 },
};
const STOPS = 16;

/** The suit as a swell of light in the cloth, at its own size with `SUIT_GLOW` round it for the light to run out in. */
const SUIT = { w: 185, h: 199, tint: 0.5, strength: 0.7, soft: 6.5 };

function bakeSuit(lit) {
  const { w, h, tint, strength, soft } = SUIT;
  const surface = CK.MakeSurface(w + 2 * SUIT_GLOW, h + 2 * SUIT_GLOW);
  const canvas = surface.getCanvas();
  canvas.clear(CK.TRANSPARENT);
  const suit = CK.Path.MakeFromSVGString(suitMarksPath("spades", [{ x: 0, y: 0, size: 100, flipped: false }]));
  const [x0, y0, x1, y1] = suit.getBounds();
  const [kx, ky] = [w / (x1 - x0), h / (y1 - y0)];
  canvas.translate(SUIT_GLOW - x0 * kx, SUIT_GLOW - y0 * ky);
  canvas.scale(kx, ky);
  const light = new CK.Paint();
  light.setAntiAlias(true);
  light.setColor(rgba(over(lit, "#FFFFFF", tint), strength));
  light.setMaskFilter(CK.MaskFilter.MakeBlur(CK.BlurStyle.Normal, soft, true));
  canvas.drawPath(suit, light);
  return surface.makeImageSnapshot();
}

/** Where a sample is cut out of the table's picture, in that picture's pixels: from over the rim to under the carved suit, the same on every cloth. */
const PIECE = { x: 596, y: 214, w: 808 };

function bakeSample(felt) {
  const table = CK.MakeImageFromEncoded(readFileSync(path.join(OUT, `cloth_${felt}.webp`)));
  const surface = CK.MakeSurface(SAMPLE.w, SAMPLE.h);
  const { x, y, w } = PIECE;
  const from = CK.XYWHRect(x, y, w, (w * SAMPLE.h) / SAMPLE.w);
  surface.getCanvas().drawImageRectCubic(table, from, CK.XYWHRect(0, 0, SAMPLE.w, SAMPLE.h), 1 / 3, 1 / 3);
  return surface.makeImageSnapshot();
}

const rgba = (hex, a) => CK.Color(...[1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)), a);

for (const [felt, [lit]] of Object.entries(FeltGradients)) {
  writeFileSync(path.join(OUT, `sample_${felt}.webp`), bakeSample(felt).encodeToBytes(CK.ImageFormat.WEBP, 92));
  writeFileSync(path.join(OUT, `light_suit_${felt}.webp`), bakeSuit(lit).encodeToBytes(CK.ImageFormat.WEBP, 88));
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
