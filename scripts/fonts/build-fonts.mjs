/**
 * Rebuilds the app's faces from the one variable source: the WOFF2 subsets the web build serves,
 * in public/fonts/, and the whole TTFs the native apps load, in assets/fonts/.
 *
 *   node scripts/fonts/build-fonts.mjs
 *
 * The output is committed, as assets/sounds/ is, so the host needs no extra tooling;
 * tests/tooling/fontSubset.test.ts fails if the locales grow a character the subsets do not carry.
 * harfbuzzjs via subset-font — WASM, no native build step.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import subsetFont from "subset-font";
import { APP_FACES, FONT_SOURCE, subsetCharacters } from "./fontSubsetChars.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const OUT_DIR = path.join(ROOT, "public", "fonts");

const chars = subsetCharacters(ROOT);
mkdirSync(OUT_DIR, { recursive: true });

/**
 * The source under `name`, which harfbuzz copies into every instance. iOS registers one file per
 * PostScript name, so instances left sharing the source's would all draw as the first one loaded, and
 * finds a face embedded in the app by that name alone, so a TTF's is its `fontFamily`.
 */
function named(source, name) {
  let entry = 12;
  while (source.toString("latin1", entry, entry + 4) !== "name") entry += 16;
  const start = source.readUInt32BE(entry + 8);
  const table = Buffer.from(source.subarray(start, start + source.readUInt32BE(entry + 12)));
  const text = Buffer.from(name, "utf16le").swap16();
  for (let record = 6; record < 6 + table.readUInt16BE(2) * 12; record += 12) {
    if (![1, 3, 4, 6].includes(table.readUInt16BE(record + 6))) continue;
    table.writeUInt16BE(text.length, record + 8);
    table.writeUInt16BE(table.length - table.readUInt16BE(4), record + 10);
  }
  const out = Buffer.concat([source, table, text]);
  out.writeUInt32BE(source.length, entry + 8);
  out.writeUInt32BE(table.length + text.length, entry + 12);
  return out;
}

const variable = readFileSync(path.join(ROOT, FONT_SOURCE));
const LICENCE_NAME_IDS = [13, 14];
for (const { family, axes } of APP_FACES) {
  const options = { variationAxes: axes, preserveNameIds: LICENCE_NAME_IDS };
  const woff2 = await subsetFont(named(variable, family.replace("_", "-")), chars, { ...options, targetFormat: "woff2" });
  const ttf = await subsetFont(named(variable, family), undefined, { ...options, keepAllGlyphs: true, targetFormat: "truetype" });
  writeFileSync(path.join(OUT_DIR, `${family}.woff2`), woff2);
  writeFileSync(path.join(ROOT, "assets", "fonts", `${family}.ttf`), ttf);
  console.log(`${family}: ${woff2.length} B WOFF2, ${ttf.length} B TTF`);
}

// Beside this script rather than in public/, which is served verbatim.
writeFileSync(
  path.join(ROOT, "scripts", "fonts", "font-subset.json"),
  `${JSON.stringify({ characters: chars, files: APP_FACES.map((f) => `${f.family}.woff2`) }, null, 2)}\n`
);

