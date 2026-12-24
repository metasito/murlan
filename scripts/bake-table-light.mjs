// Bakes the table's lights into assets/images/table/, each once per cloth and in the cloth's own light: the two that
// say whose turn it is, and the carved suit's.
//
//   node scripts/bake-table-light.mjs
import { createRequire } from "node:module";
import { writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { FeltGradients, over, TableLook } from "../lib/tokens.ts";
import { suitMarksPath } from "../components/cardFaceModel.ts";

const OUT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "assets", "images", "table");
const skiaRequire = createRequire(createRequire(import.meta.url).resolve("@shopify/react-native-skia/package.json"));
const CK = await skiaRequire("canvaskit-wasm/bin/full/canvaskit.js")({ locateFile: (f) => skiaRequire.resolve(`canvaskit-wasm/bin/full/${f}`) });

/** `warm` is how much of the middle is lamp white and not cloth, `strength` its opacity, `narrow` how fast it falls. Half the size it is drawn at: it is all blur. */
const LIGHTS = {
  turn: { w: 230, h: 180, warm: 0.42, strength: 0.72, narrow: 4.5 },
  hand: { w: 272, h: 88, warm: 0.55, strength: 0.9, narrow: 2.6 },
};
const STOPS = 16;

/** The suit's light at twice its size: clear in the middle, gathering toward an outline as bright as white. */
const SUIT = { w: 370, h: 398, pad: 6, tint: 0.45, middle: 0.1, rim: 0.42, glow: 34, line: 3.5 };

function bakeSuit(lit) {
  const { w, h, pad, tint, middle, rim, glow, line } = SUIT;
  const surface = CK.MakeSurface(w, h);
  const canvas = surface.getCanvas();
  canvas.clear(CK.TRANSPARENT);
  const path = CK.Path.MakeFromSVGString(suitMarksPath("spades", [{ x: 0, y: 0, size: 100, flipped: false }]));
  const [x0, y0, x1, y1] = path.getBounds();
  const [kx, ky] = [(w - 2 * pad) / (x1 - x0), (h - 2 * pad) / (y1 - y0)];
  canvas.translate(pad - x0 * kx, pad - y0 * ky);
  canvas.scale(kx, ky);
  const own = over(lit, "#FFFFFF", tint);
  const fill = new CK.Paint();
  fill.setAntiAlias(true);
  fill.setShader(CK.Shader.MakeRadialGradient([0, 0.05 * (y1 - y0)], 0.6 * (x1 - x0), [rgba(own, middle), rgba(own, 2 * middle)], [0, 1], CK.TileMode.Clamp));
  canvas.drawPath(path, fill);
  const stroke = (width, color, blur) => {
    const paint = new CK.Paint();
    paint.setAntiAlias(true);
    paint.setStyle(CK.PaintStyle.Stroke);
    paint.setStrokeWidth(width / kx);
    paint.setColor(color);
    if (blur) paint.setMaskFilter(CK.MaskFilter.MakeBlur(CK.BlurStyle.Normal, blur / kx, true));
    canvas.drawPath(path, paint);
  };
  canvas.save();
  canvas.clipPath(path, CK.ClipOp.Intersect, true);
  stroke(glow, rgba(own, rim), glow / 2);
  canvas.restore();
  stroke(line, rgba(over(own, "#FFFFFF", 0.7), 0.95), 0);
  return surface.makeImageSnapshot();
}

const rgba = (hex, a) => CK.Color(...[1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)), a);

for (const [felt, [lit]] of Object.entries(FeltGradients)) {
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
