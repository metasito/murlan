// Bakes the piece of every table a cloth is chosen by into assets/images/table/.
//
//   node scripts/art/bake-table-light.mjs
import { createRequire } from "node:module";
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { FeltGradients } from "../../lib/tokens.ts";
import { CLOTH_COPIES, TABLE_ART } from "../../components/table/clothRect.ts";
import { LOW_LAMP } from "../../components/table/lampLight.ts";
import { SAMPLE } from "../../components/lookPlaces.ts";

const OUT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "assets", "images", "table");
const skiaRequire = createRequire(createRequire(import.meta.url).resolve("@shopify/react-native-skia/package.json"));
const CK = await skiaRequire("canvaskit-wasm/bin/full/canvaskit.js")({ locateFile: (f) => skiaRequire.resolve(`canvaskit-wasm/bin/full/${f}`) });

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

const rgba = (hex, a) => CK.Color(...[1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)), a);

for (const felt of Object.keys(FeltGradients)) {
  writeFileSync(path.join(OUT, `sample_${felt}.webp`), bakeSample(felt).encodeToBytes(CK.ImageFormat.WEBP, 92));
}
