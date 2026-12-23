/**
 * Rebuilds public/fonts/ — the WOFF2 subsets the web build serves — and the deck
 * family's whole TTFs in assets/fonts/, for the native apps.
 *
 *   node scripts/build-fonts.mjs
 *
 * `@expo-google-fonts/*` ships TTF only, and the weights the app uses are
 * 2,123,508 bytes of it. Every one carries the full Latin-Extended coverage
 * Google publishes; the app renders three locales and usernames the server
 * limits to [a-zA-Z0-9_] (RegisterSchema, shared/httpSchemas.ts), so most of that
 * is glyphs nothing can ever ask for.
 *
 * Subsetting runs here rather than in the build so the host needs no
 * extra tooling: the output is committed, exactly as assets/sounds/ is, and
 * tests/tooling/fontSubset.test.ts fails if the locales grow a character the shipped
 * subsets do not carry.
 *
 * harfbuzzjs via subset-font — WASM, no native build step.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import subsetFont from "subset-font";
import { DECK_FONTS, DECK_SOURCE, subsetCharacters, WEB_FONTS } from "./fontSubsetChars.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const OUT_DIR = path.join(ROOT, "public", "fonts");
// Resolved through Node, not `ROOT + "node_modules/…"`: a git worktree has
// no `node_modules` of its own and depends on the ancestor lookup finding
// the real one.
const require = createRequire(import.meta.url);

const chars = subsetCharacters(ROOT);
mkdirSync(OUT_DIR, { recursive: true });

let before = 0;
let after = 0;

for (const font of WEB_FONTS) {
  const source = require.resolve(`${font.pkg}/${font.weight}/${font.family}.ttf`);
  const ttf = readFileSync(source);
  const woff2 = await subsetFont(ttf, chars, { targetFormat: "woff2" });
  writeFileSync(path.join(OUT_DIR, `${font.family}.woff2`), woff2);
  before += ttf.length;
  after += woff2.length;
  console.log(
    `${font.family}: ${ttf.length} B TTF -> ${woff2.length} B WOFF2`
  );
}

/**
 * The source under `name`, which harfbuzz copies into every instance. iOS registers one file per
 * PostScript name, so instances left sharing the source's would all draw as the first one loaded.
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

const deckSource = readFileSync(path.join(ROOT, DECK_SOURCE));
const LICENCE_NAME_IDS = [13, 14];
for (const { family, axes } of DECK_FONTS) {
  const source = named(deckSource, family.replace("_", "-"));
  const options = { variationAxes: axes, preserveNameIds: LICENCE_NAME_IDS };
  const woff2 = await subsetFont(source, chars, { ...options, targetFormat: "woff2" });
  const ttf = await subsetFont(source, undefined, { ...options, keepAllGlyphs: true, targetFormat: "truetype" });
  writeFileSync(path.join(OUT_DIR, `${family}.woff2`), woff2);
  writeFileSync(path.join(ROOT, "assets", "fonts", `${family}.ttf`), ttf);
  console.log(`${family}: ${woff2.length} B WOFF2, ${ttf.length} B TTF`);
}

// Beside this script rather than in public/, which is served verbatim.
writeFileSync(
  path.join(ROOT, "scripts", "font-subset.json"),
  `${JSON.stringify({ characters: chars, files: WEB_FONTS.map((f) => `${f.family}.woff2`) }, null, 2)}\n`
);

console.log(`\n${before} B -> ${after} B (${chars.length} characters)`);
