// tests/tooling/fontSubset.test.ts — the shipped WOFF2 subsets still cover every
// character the app can render.
//
// public/fonts/*.woff2 are built from an explicit character set
// (scripts/build-fonts.mjs) and committed, so a new string carrying a glyph
// they were not built with renders as tofu on the web and nowhere else — no
// error, no warning, in a language most of the player base reads. This is the
// only thing that says otherwise.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import path from "node:path";
import subsetFont from "subset-font";
import { subsetCharacters, WEB_FONTS } from "../../scripts/fontSubsetChars.mjs";
import { cmapCodepoints } from "../helpers/cmap.ts";
import { SUIT_GLYPHS } from "../../components/cardFaceModel.ts";
import { SUPPORTED_LOCALES, catalogs } from "../../shared/i18n.ts";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const fontsDir = path.join(repoRoot, "public", "fonts");

const require = createRequire(import.meta.url);
const fonts = WEB_FONTS as { pkg: string; weight: string; family: string }[];

const manifest: { characters: string; files: string[] } = JSON.parse(
  readFileSync(path.join(repoRoot, "scripts", "font-subset.json"), "utf8")
);

/**
 * What a needed character the source face draws but `woff2` does not: those render as tofu, or in
 * the fallback face. A character the source face lacks falls back whatever the subset holds.
 */
async function tofu(font: (typeof fonts)[number], woff2: Buffer, needed: string): Promise<string[]> {
  const [source, shipped] = await Promise.all([
    cmapCodepoints(readFileSync(require.resolve(`${font.pkg}/${font.weight}/${font.family}.ttf`))),
    cmapCodepoints(woff2),
  ]);
  return [...needed].filter((ch) => source.has(ch.codePointAt(0)!) && !shipped.has(ch.codePointAt(0)!));
}

test("each shipped face draws every character the app can render that its source face draws", async () => {
  const needed = subsetCharacters(repoRoot) as string;
  for (const font of fonts) {
    const missing = await tofu(font, readFileSync(path.join(fontsDir, `${font.family}.woff2`)), needed);
    assert.deepEqual(missing, [], `run \`node scripts/build-fonts.mjs\` — ${font.family}.woff2 has no glyph for ${JSON.stringify(missing.join(""))}`);
  }
});

test("each shipped face draws every catalogue string in the case the app draws it in", async () => {
  const drawn = new Set<string>();
  for (const locale of SUPPORTED_LOCALES)
    for (const text of Object.values(catalogs[locale] as Record<string, string>))
      for (const cased of [text, text.toLocaleUpperCase(locale), text.toLocaleLowerCase(locale)]) for (const ch of cased) drawn.add(ch);
  assert.ok(drawn.has("Ò"), "no catalogue string upper-cases to Ò any more: the check has stopped seeing runtime case forms");
  const needed = [...drawn].filter((ch) => !/\s/u.test(ch)).join("");
  for (const font of fonts) {
    const missing = await tofu(font, readFileSync(path.join(fontsDir, `${font.family}.woff2`)), needed);
    assert.deepEqual(missing, [], `run \`node scripts/build-fonts.mjs\` — ${font.family}.woff2 has no glyph for ${JSON.stringify(missing.join(""))}`);
  }
});

const ORDINAL_MARKS = /[°ºª]/gu;

/** Each ordinal mark the catalogue writes that a display face's own source cannot draw: those fall back to another face. */
async function ordinalsOutsideDisplayFaces(marks: Set<string>): Promise<string[]> {
  const display = fonts.filter((f) => f.family.startsWith("Rajdhani"));
  assert.ok(display.length > 0, "no Rajdhani face is shipped: the check is not looking");
  const missing = new Set<string>();
  for (const font of display) {
    const source = await cmapCodepoints(readFileSync(require.resolve(`${font.pkg}/${font.weight}/${font.family}.ttf`)));
    for (const mark of marks) if (!source.has(mark.codePointAt(0)!)) missing.add(mark);
  }
  return [...missing];
}

const catalogueOrdinals = () => {
  const marks = new Set<string>();
  for (const locale of SUPPORTED_LOCALES)
    for (const text of Object.values(catalogs[locale] as Record<string, string>)) for (const m of text.match(ORDINAL_MARKS) ?? []) marks.add(m);
  return marks;
};

test("every ordinal mark the catalogue writes is one the display face draws", async () => {
  const marks = catalogueOrdinals();
  assert.ok(marks.size > 0, "no catalogue string carries an ordinal mark: the check is not looking");
  assert.deepEqual(await ordinalsOutsideDisplayFaces(marks), []);
});

test("an ordinal mark the display face lacks is caught", async () => {
  assert.deepEqual(await ordinalsOutsideDisplayFaces(new Set(["º"])), ["º"]);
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
  const [font] = fonts;
  const dropped = "ë";
  assert.ok(needed.includes(dropped), `the app no longer renders ${dropped}; plant another character`);
  const dir = mkdtempSync(path.join(tmpdir(), "font-subset-"));
  try {
    const ttf = readFileSync(require.resolve(`${font.pkg}/${font.weight}/${font.family}.ttf`));
    const planted = path.join(dir, `${font.family}.woff2`);
    writeFileSync(planted, await subsetFont(ttf, needed.replace(dropped, ""), { targetFormat: "woff2" }));
    assert.deepEqual(await tofu(font, readFileSync(planted), needed), [dropped]);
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
    `run \`node scripts/build-fonts.mjs\` — these render as tofu on web: ${JSON.stringify(missing.join(""))}`
  );
});

test("every weight the app loads is shipped and declared", () => {
  // Three things have to name the same faces: the styles that draw with
  // them, the files, and the @font-face block. A weight missing from any of
  // them renders in the fallback face with no error anywhere.
  const families = (WEB_FONTS as { family: string }[]).map((f) => f.family);
  assert.deepEqual(manifest.files, families.map((f) => `${f}.woff2`));

  const shell = readFileSync(path.join(repoRoot, "public", "index.html"), "utf8");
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
  // The number PERF-02 is about: the TTFs run to about 2 MB. A build that
  // stopped subsetting would pass both tests above and ship all of it.
  const total = manifest.files.reduce((sum, f) => sum + statSync(path.join(fontsDir, f)).size, 0);
  const BUDGET = 300_000;
  assert.ok(total < BUDGET, `${total} B of web fonts, over the ${BUDGET} B budget`);
});

/**
 * Characters the app writes that neither shipped face draws, so the platform's own symbol face does
 * (docs/adr/0021-suits-in-text-fall-back-to-the-system-symbol-face.md). The card art never relies on it.
 */
const SYSTEM_SYMBOLS = "─▸♠♣♦";

const EMOJI = /[\u{1F000}-\u{1FFFF}️]/u;

/** Each character the app can write that no shipped face draws and is neither emoji nor a recorded system symbol. */
async function undrawnSymbols(needed: string, recorded: string): Promise<string[]> {
  const drawn = new Set<number>();
  for (const font of fonts)
    for (const cp of await cmapCodepoints(readFileSync(require.resolve(`${font.pkg}/${font.weight}/${font.family}.ttf`)))) drawn.add(cp);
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
