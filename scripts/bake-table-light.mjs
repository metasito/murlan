// Bakes the table's lights into assets/images/table/: the carved suit's, once per cloth and in the cloth's own light; the piece of every table a cloth is chosen by; and once for all of them
// each suit as a royal straight presses it in.
//
//   node scripts/bake-table-light.mjs
import { createRequire } from "node:module";
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { FeltGradients, over, RoyalFx, TableLook } from "../lib/tokens.ts";
import { suitMarksPath } from "../components/cardFaceModel.ts";
import { CLOTH_COPIES, GROOVE_PIXELS, SUIT_GLOW, TABLE_ART } from "../components/table/clothRect.ts";
import { LOW_LAMP } from "../components/table/lampLight.ts";
import { SAMPLE } from "../components/lookPlaces.ts";

const OUT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "assets", "images", "table");
const skiaRequire = createRequire(createRequire(import.meta.url).resolve("@shopify/react-native-skia/package.json"));
const CK = await skiaRequire("canvaskit-wasm/bin/full/canvaskit.js")({ locateFile: (f) => skiaRequire.resolve(`canvaskit-wasm/bin/full/${f}`) });

/** The suit as a swell of light in the cloth, at its own size with `SUIT_GLOW` round it for the light to run out in. */
const SUIT = { w: 185, h: 199, pixels: 3, tint: 0.32, strength: 0.8, soft: 6.5 };

/** A royal straight's suit laid into the cloth: lit along its foot, and under the shade of the cloth's edge at its head. */
const INLAY = { lit: 0.16, deep: 0.45, edge: { wide: 9, soft: 3.5, strength: 0.55, down: 2.5 } };

/** A canvas as large as the suit with `SUIT_GLOW` round it, scaled to the suit's own path. */
function onSuit(pixels, draw, of = "spades") {
  const { w, h } = SUIT;
  const surface = CK.MakeSurface((w + 2 * SUIT_GLOW) * pixels, (h + 2 * SUIT_GLOW) * pixels);
  const canvas = surface.getCanvas();
  canvas.clear(CK.TRANSPARENT);
  canvas.scale(pixels, pixels);
  const suit = CK.Path.MakeFromSVGString(suitMarksPath(of, [{ x: 0, y: 0, size: 100, flipped: false }]));
  const [x0, y0, x1, y1] = suit.getBounds();
  const [kx, ky] = [w / (x1 - x0), h / (y1 - y0)];
  canvas.translate(SUIT_GLOW - x0 * kx, SUIT_GLOW - y0 * ky);
  canvas.scale(kx, ky);
  draw(canvas, suit, kx);
  return surface.makeImageSnapshot();
}

/** Where a sample is cut out of the table's picture, in the picture's units: from over the rim to under the carved suit, the same on every cloth. */
const PIECE = { x: 298, y: 107, w: 404 };

function bakeSample(felt) {
  const table = CK.MakeImageFromEncoded(readFileSync(path.join(OUT, "sharp", `table_large_${felt}.webp`)));
  const surface = CK.MakeSurface(SAMPLE.w, SAMPLE.h);
  const { x, y, w } = PIECE;
  const { px, x: left, y: top } = CLOTH_COPIES.tableLarge;
  const from = CK.XYWHRect((x - left) * px, (y - top) * px, w * px, (w * px * SAMPLE.h) / SAMPLE.w);
  const all = CK.XYWHRect(0, 0, SAMPLE.w, SAMPLE.h);
  surface.getCanvas().drawImageRectOptions(table, from, all, CK.FilterMode.Linear, CK.MipmapMode.Linear, null);
  // In the lamp the chosen cloth lies under (components/LookTable.tsx).
  const lamp = CK.MakeImageFromEncoded(readFileSync(path.join(OUT, "lamp_top.webp")));
  const k = lamp.width() / TABLE_ART.w;
  surface.getCanvas().drawImageRectOptions(lamp, CK.XYWHRect(x * k, y * k, w * k, (w * k * SAMPLE.h) / SAMPLE.w), all, CK.FilterMode.Linear, CK.MipmapMode.None, null);
  surface.getCanvas().drawColor(rgba("#000000", LOW_LAMP));
  return surface.makeImageSnapshot();
}
const bakeSuit = (lit) =>
  onSuit(SUIT.pixels, (canvas, suit) => {
    const { tint, strength, soft } = SUIT;
    const light = new CK.Paint();
    light.setAntiAlias(true);
    light.setColor(rgba(over(lit, TableLook.lamp, tint), strength));
    light.setMaskFilter(CK.MaskFilter.MakeBlur(CK.BlurStyle.Normal, soft, true));
    canvas.drawPath(suit, light);
  });

const bakeInlay = (colour, of) =>
  onSuit(GROOVE_PIXELS, (canvas, suit, unit) => {
    const [x0, y0, , y1] = suit.getBounds();
    const fill = new CK.Paint();
    fill.setAntiAlias(true);
    fill.setShader(CK.Shader.MakeLinearGradient([x0, y0], [x0, y1], [rgba(over(colour, "#000000", INLAY.deep), 1), rgba(over(colour, "#FFFFFF", INLAY.lit), 1)], null, CK.TileMode.Clamp));
    canvas.drawPath(suit, fill);
    const { wide, soft, strength, down } = INLAY.edge;
    const edge = new CK.Paint();
    edge.setAntiAlias(true);
    edge.setStyle(CK.PaintStyle.Stroke);
    edge.setStrokeWidth(wide / unit);
    edge.setColor(rgba("#000000", strength));
    edge.setMaskFilter(CK.MaskFilter.MakeBlur(CK.BlurStyle.Normal, soft / unit, true));
    canvas.clipPath(suit, CK.ClipOp.Intersect, true);
    canvas.translate(0, down / unit);
    canvas.drawPath(suit, edge);
  }, of);

const rgba = (hex, a) => CK.Color(...[1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)), a);

for (const [of, { deep }] of Object.entries(RoyalFx.suits)) {
  writeFileSync(path.join(OUT, `royal_${of}.webp`), bakeInlay(deep, of).encodeToBytes(CK.ImageFormat.WEBP, 82));
}
for (const [felt, [lit]] of Object.entries(FeltGradients)) {
  writeFileSync(path.join(OUT, `sample_${felt}.webp`), bakeSample(felt).encodeToBytes(CK.ImageFormat.WEBP, 92));
  writeFileSync(path.join(OUT, `light_suit_${felt}.webp`), bakeSuit(lit).encodeToBytes(CK.ImageFormat.WEBP, 88));
}
