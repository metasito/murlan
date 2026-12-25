// Bakes the table's lights into assets/images/table/, each once per cloth and in the cloth's own light: the two that
// say whose turn it is, and the carved suit's; and once for all of them the light in that suit's groove.
//
//   node scripts/bake-table-light.mjs
import { createRequire } from "node:module";
import { writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { FeltGradients, over, TableLook } from "../lib/tokens.ts";
import { suitMarksPath } from "../components/cardFaceModel.ts";
import { GROOVE_PIXELS, SUIT_GLOW } from "../components/table/clothRect.ts";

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

/** The groove's light, widest and faintest first: how wide it is drawn, how far it falls into the cloth and how bright, and under it the shade of the lip it is pressed under. */
const GROOVE = { shade: { wide: 2.6, soft: 0.9, strength: 0.42, up: 1.7 }, lights: [{ wide: 11, soft: 5, strength: 0.42 }, { wide: 4.4, soft: 1.5, strength: 0.6 }, { wide: 1.9, soft: 0.35, strength: 1 }] };

/** A canvas as large as the suit with `SUIT_GLOW` round it, scaled to the suit's own path. */
function onSuit(pixels, draw) {
  const { w, h } = SUIT;
  const surface = CK.MakeSurface((w + 2 * SUIT_GLOW) * pixels, (h + 2 * SUIT_GLOW) * pixels);
  const canvas = surface.getCanvas();
  canvas.clear(CK.TRANSPARENT);
  canvas.scale(pixels, pixels);
  const suit = CK.Path.MakeFromSVGString(suitMarksPath("spades", [{ x: 0, y: 0, size: 100, flipped: false }]));
  const [x0, y0, x1, y1] = suit.getBounds();
  const [kx, ky] = [w / (x1 - x0), h / (y1 - y0)];
  canvas.translate(SUIT_GLOW - x0 * kx, SUIT_GLOW - y0 * ky);
  canvas.scale(kx, ky);
  draw(canvas, suit, kx);
  return surface.makeImageSnapshot();
}

const bakeSuit = (lit) =>
  onSuit(1, (canvas, suit) => {
    const { tint, strength, soft } = SUIT;
    const light = new CK.Paint();
    light.setAntiAlias(true);
    light.setColor(rgba(over(lit, "#FFFFFF", tint), strength));
    light.setMaskFilter(CK.MaskFilter.MakeBlur(CK.BlurStyle.Normal, soft, true));
    canvas.drawPath(suit, light);
  });

const bakeGroove = () =>
  onSuit(GROOVE_PIXELS, (canvas, suit, unit) => {
    const run = ({ wide, soft, strength }, colour) => {
      const paint = new CK.Paint();
      paint.setAntiAlias(true);
      paint.setStyle(CK.PaintStyle.Stroke);
      paint.setStrokeJoin(CK.StrokeJoin.Round);
      paint.setStrokeWidth(wide / unit);
      paint.setColor(rgba(colour, strength));
      paint.setMaskFilter(CK.MaskFilter.MakeBlur(CK.BlurStyle.Normal, soft / unit, true));
      canvas.drawPath(suit, paint);
    };
    const { shade, lights } = GROOVE;
    canvas.save();
    canvas.translate(0, -shade.up / unit);
    run(shade, "#000000");
    canvas.restore();
    for (const light of lights) run(light, over(TableLook.lamp, "#FFFFFF", 0.35));
  });

const rgba = (hex, a) => CK.Color(...[1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)), a);

writeFileSync(path.join(OUT, "light_groove.webp"), bakeGroove().encodeToBytes(CK.ImageFormat.WEBP, 82));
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
