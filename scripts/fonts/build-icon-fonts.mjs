/**
 * Rebuilds assets/fonts/Ionicons.subset.ttf, the glyph map that goes with it and the manifest
 * recording what they were built from.
 *
 *   node scripts/fonts/build-icon-fonts.mjs && python3 scripts/fonts/embolden-icons.py
 *
 * @expo/vector-icons ships the face whole — 389,724 B — for the
 * few dozen glyphs this app draws. Committed rather than built on deploy, the
 * same way public/fonts/ and assets/sounds/ are, so the host needs no extra
 * tooling. tests/tooling/iconSubset.test.ts fails if a new icon is used that the shipped
 * subset was not built with.
 *
 * TTF out, not WOFF2: metro.config.js resolves the vendor .ttf specifier to
 * these, and @expo/vector-icons' own font loading expects a TTF.
 */
import { mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import subsetFont from "subset-font";
import { iconCharacters, iconGlyphs, vectorIconsVendorDir } from "./iconSubsetChars.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const VENDOR = vectorIconsVendorDir("Fonts");
const OUT_DIR = path.join(ROOT, "assets", "fonts");

const chars = iconCharacters(ROOT);
mkdirSync(OUT_DIR, { recursive: true });

const manifest = {};
for (const family of ["Ionicons"]) {
  const sourcePath = path.join(VENDOR, `${family}.ttf`);
  const subset = await subsetFont(readFileSync(sourcePath), chars[family], {
    targetFormat: "truetype",
  });
  const out = path.join(OUT_DIR, `${family}.subset.ttf`);
  writeFileSync(out, subset);
  manifest[family] = chars[family];
  const before = statSync(sourcePath).size;
  const after = statSync(out).size;
  console.log(
    `${family}: ${before} -> ${after} B (${Math.round((1 - after / before) * 100)}% smaller), ` +
      `${[...chars[family]].length} glyphs`
  );
}

writeFileSync(
  path.join(ROOT, "scripts", "fonts", "icon-subset.json"),
  JSON.stringify(manifest, null, 2) + "\n"
);
writeFileSync(
  path.join(ROOT, "scripts", "metro", "ionicons.glyphs.json"),
  JSON.stringify(iconGlyphs(ROOT).Ionicons, null, 2) + "\n"
);
