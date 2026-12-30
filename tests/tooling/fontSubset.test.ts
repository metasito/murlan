// tests/tooling/fontSubset.test.ts — the shipped WOFF2 subsets still cover every
// character the app can render.
//
// public/fonts/*.woff2 are built from an explicit character set
// (scripts/fonts/build-fonts.mjs) and committed, so a new string carrying a glyph
// they were not built with renders as tofu on the web and nowhere else — no
// error, no warning, in a language most of the player base reads. This is the
// only thing that says otherwise.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import path from "node:path";
import subsetFont from "subset-font";
import { loadFont, shapeRun } from "../../scripts/fonts/build-text-metrics.mjs";
import { APP_FACES, FONT_SOURCE, subsetCharacters } from "../../scripts/fonts/fontSubsetChars.mjs";
import { cmapCodepoints } from "../helpers/cmap.ts";
import { SUIT_GLYPHS } from "../../components/cardFaceModel.ts";
import { SUPPORTED_LOCALES, catalogs } from "../../shared/i18n.ts";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const fontsDir = path.join(repoRoot, "public", "fonts");

const fontSource = readFileSync(path.join(repoRoot, FONT_SOURCE));
const families = APP_FACES.map(({ family }) => family);
const shippedFiles = families.flatMap((family) => [`public/fonts/${family}.woff2`, `assets/fonts/${family}.ttf`]);

const manifest: { characters: string; files: string[] } = JSON.parse(
  readFileSync(path.join(repoRoot, "scripts", "fonts", "font-subset.json"), "utf8")
);

/**
 * What a needed character the source face draws but `shipped` does not: those render as tofu, or in
 * the fallback face. A character the source face lacks falls back whatever the subset holds.
 */
async function tofu(source: Buffer, shipped: Buffer, needed: string): Promise<string[]> {
  const [drawable, drawn] = await Promise.all([cmapCodepoints(source), cmapCodepoints(shipped)]);
  return [...needed].filter((ch) => drawable.has(ch.codePointAt(0)!) && !drawn.has(ch.codePointAt(0)!));
}

test("each shipped face draws every character the app can render that its source face draws", async () => {
  const needed = subsetCharacters(repoRoot) as string;
  for (const file of shippedFiles) {
    const missing = await tofu(fontSource, readFileSync(path.join(repoRoot, file)), needed);
    assert.deepEqual(missing, [], `run \`node scripts/fonts/build-fonts.mjs\` — ${file} has no glyph for ${JSON.stringify(missing.join(""))}`);
  }
});

test("each shipped face draws every catalogue string in the case the app draws it in", async () => {
  const drawn = new Set<string>();
  for (const locale of SUPPORTED_LOCALES)
    for (const text of Object.values(catalogs[locale] as Record<string, string>))
      for (const cased of [text, text.toLocaleUpperCase(locale), text.toLocaleLowerCase(locale)]) for (const ch of cased) drawn.add(ch);
  assert.ok(drawn.has("Ò"), "no catalogue string upper-cases to Ò any more: the check has stopped seeing runtime case forms");
  const needed = [...drawn].filter((ch) => !/\s/u.test(ch)).join("");
  for (const file of shippedFiles) {
    const missing = await tofu(fontSource, readFileSync(path.join(repoRoot, file)), needed);
    assert.deepEqual(missing, [], `run \`node scripts/fonts/build-fonts.mjs\` — ${file} has no glyph for ${JSON.stringify(missing.join(""))}`);
  }
});

test("the source family draws every letter, digit and punctuation mark the app can render", async () => {
  const drawable = await cmapCodepoints(fontSource);
  const missing = [...subsetCharacters(repoRoot)].filter((ch) => /[\p{L}\p{N}\p{P}]/u.test(ch) && !drawable.has(ch.codePointAt(0)!));
  assert.deepEqual(missing, []);
});

test("each shipped face keeps tabular figures and a PostScript name of its own", async () => {
  assert.ok(APP_FACES.length > 0, "no face is listed: the check is not looking");
  for (const file of shippedFiles) {
    const { face, font } = await loadFont(readFileSync(path.join(repoRoot, file)));
    const widths = (tabular: boolean) => new Set(shapeRun(font, "0123456789", tabular).map((g) => g.advance)).size;
    assert.ok(widths(false) > 1, `${file}: the default figures are already of one width`);
    assert.equal(widths(true), 1, `${file}: tnum does not give the figures one width`);
    if (file.endsWith(".woff2")) assert.equal(face.getName(6, "en"), path.parse(file).name.replace("_", "-"), file);
  }
});

test("the native builds embed every face under the name the styles use: the file's on Android, the font's own on iOS", async () => {
  const { plugins } = JSON.parse(readFileSync(path.join(repoRoot, "app.json"), "utf8")).expo;
  const [, options] = plugins.find((plugin: unknown) => Array.isArray(plugin) && plugin[0] === "expo-font") ?? [];
  assert.deepEqual(options?.fonts, families.map((family) => `./assets/fonts/${family}.ttf`));
  for (const family of families) {
    const { face } = await loadFont(readFileSync(path.join(repoRoot, "assets", "fonts", `${family}.ttf`)));
    assert.deepEqual([1, 6].map((id) => face.getName(id, "en")), [family, family], "iOS finds no such font, and startup waits to load it");
  }
});

const ORDINAL_MARKS = /[°ºª]/gu;

/** Each ordinal mark the catalogue writes that the family cannot draw: those fall back to another face. */
async function undrawnOrdinals(marks: Set<string>): Promise<string[]> {
  const drawable = await cmapCodepoints(fontSource);
  return [...marks].filter((mark) => !drawable.has(mark.codePointAt(0)!));
}

const catalogueOrdinals = () => {
  const marks = new Set<string>();
  for (const locale of SUPPORTED_LOCALES)
    for (const text of Object.values(catalogs[locale] as Record<string, string>)) for (const m of text.match(ORDINAL_MARKS) ?? []) marks.add(m);
  return marks;
};

test("every ordinal mark the catalogue writes is one the family draws", async () => {
  const marks = catalogueOrdinals();
  assert.ok(marks.size > 0, "no catalogue string carries an ordinal mark: the check is not looking");
  assert.deepEqual(await undrawnOrdinals(marks), []);
});

test("a mark the family lacks is caught", async () => {
  assert.deepEqual(await undrawnOrdinals(new Set(["Ж"])), ["Ж"]);
});

test("a sentence takes its place's ordinal from positionLabel, never writes the mark after a placeholder", () => {
  const owner = /^result\.position\d$/;
  const restated: string[] = [];
  let owned = 0;
  for (const locale of SUPPORTED_LOCALES)
    for (const [key, text] of Object.entries(catalogs[locale] as Record<string, string>)) {
      if (owner.test(key)) owned += 1;
      else if (/\}\}[°ºª]/u.test(text)) restated.push(`${locale}:${key}`);
    }
  assert.equal(owned, 4 * SUPPORTED_LOCALES.length, "the ordinal's owner keys are gone: the check is not looking");
  assert.deepEqual(restated, []);
});

test("a face subset without one needed glyph is caught", async () => {
  const needed = subsetCharacters(repoRoot) as string;
  const [family] = families;
  const dropped = "ë";
  assert.ok(needed.includes(dropped), `the app no longer renders ${dropped}; plant another character`);
  const dir = mkdtempSync(path.join(tmpdir(), "font-subset-"));
  try {
    const planted = path.join(dir, `${family}.woff2`);
    writeFileSync(planted, await subsetFont(fontSource, needed.replace(dropped, ""), { targetFormat: "woff2" }));
    assert.deepEqual(await tofu(fontSource, readFileSync(planted), needed), [dropped]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("the manifest lists every character the app can render", () => {
  const needed = subsetCharacters(repoRoot) as string;
  const have = new Set(manifest.characters);
  const missing = [...needed].filter((ch) => !have.has(ch));
  assert.deepEqual(
    missing,
    [],
    `run \`node scripts/fonts/build-fonts.mjs\` — these render as tofu on web: ${JSON.stringify(missing.join(""))}`
  );
});

test("every weight the app loads is shipped and declared", () => {
  // Three things have to name the same faces: the styles that draw with
  // them, the files, and the @font-face block. A weight missing from any of
  // them renders in the fallback face with no error anywhere.
  assert.deepEqual(manifest.files, families.map((f) => `${f}.woff2`));

  const shell = readFileSync(path.join(repoRoot, "public", "index.html"), "utf8");
  assert.deepEqual([...shell.matchAll(/font-family: "([^"]+)";\s*src:/g)].map((m) => m[1]), families);
  for (const family of families) {
    const at = path.join(fontsDir, `${family}.woff2`);
    assert.ok(existsSync(at), `${family}.woff2 is declared and not here`);
    assert.ok(statSync(at).size > 0, `${family}.woff2 is empty`);
    assert.ok(
      shell.includes(`font-family: "${family}"`) && shell.includes(`/fonts/${family}.woff2`),
      `public/index.html declares no @font-face for ${family}`
    );
    assert.ok(
      shell.includes(`"${family}",`) || shell.includes(`"${family}"]`),
      `public/index.html never asks for ${family}, so the first layout using it is laid out in the fallback face`
    );

  }
});

test("subsetting is what makes the web build small, not a rounding error", () => {
  const total = manifest.files.reduce((sum, f) => sum + statSync(path.join(fontsDir, f)).size, 0);
  const BUDGET = 300_000;
  assert.ok(total < BUDGET, `${total} B of web fonts, over the ${BUDGET} B budget`);
});

/**
 * Characters the app writes that no shipped face draws, so the platform's own symbol face does
 * (docs/adr/0021-suits-in-text-fall-back-to-the-system-symbol-face.md). The card art never relies on it.
 */
const SYSTEM_SYMBOLS = "─▸♠♣♥♦";

const EMOJI = /[\u{1F000}-\u{1FFFF}️]/u;

/** Each character the app can write that no shipped face draws and is neither emoji nor a recorded system symbol. */
async function undrawnSymbols(needed: string, recorded: string): Promise<string[]> {
  const drawn = await cmapCodepoints(fontSource);
  return [...needed].filter((ch) => !drawn.has(ch.codePointAt(0)!) && !EMOJI.test(ch) && !recorded.includes(ch));
}

test("every non-emoji character the app writes is drawn by a shipped face or recorded as a system symbol", async () => {
  assert.deepEqual(await undrawnSymbols(subsetCharacters(repoRoot) as string, SYSTEM_SYMBOLS), []);
});

test("a recorded system symbol is one no shipped face draws, so the record shrinks when a face gains it", async () => {
  const stale = [...SYSTEM_SYMBOLS].filter((ch) => !EMOJI.test(ch));
  assert.deepEqual(await undrawnSymbols(SYSTEM_SYMBOLS, ""), stale, "a recorded symbol is now drawn by a shipped face: remove it from SYSTEM_SYMBOLS");
});

test("all four suits are written in text and drawn as card art without a font", () => {
  const needed = subsetCharacters(repoRoot) as string;
  for (const suit of "♠♣♦♥") assert.ok(needed.includes(suit), `no source writes ${suit} any more: the suit check is not looking`);
  assert.deepEqual(Object.keys(SUIT_GLYPHS).sort(), ["clubs", "diamonds", "hearts", "spades"]);
  for (const path of Object.values(SUIT_GLYPHS)) assert.match(path, /^M/, "a suit's card art is a vector path");
});

test("a character no face draws and nothing records is caught", async () => {
  assert.deepEqual(await undrawnSymbols("♠a", ""), ["♠"]);
});
