// tests/tooling/iconSubset.test.ts — the shipped icon subsets carry every glyph the app
// can render, and no icon name is built at runtime where the resolver cannot
// follow it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import path from "node:path";
import { cmapCodepoints } from "../helpers/cmap.ts";
import { analyzeIcons, analyzeSnippet, iconCharacters, iconGlyphs, vectorIconsVendorDir } from "../../scripts/fonts/iconSubsetChars.mjs";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const glyphmapDir = vectorIconsVendorDir("glyphmaps");
const fontsDir = vectorIconsVendorDir("Fonts");

interface Unresolved {
  file: string;
  line: number;
  family: string | null;
  expr: string;
}
interface Analysis {
  Ionicons: string[];
  unresolved: Unresolved[];
  literals: unknown[];
}

test("every icon name the app uses exists in its family's glyphmap", () => {
  const names = analyzeIcons(repoRoot) as Analysis;
  for (const family of ["Ionicons"] as const) {
    const glyphMap = JSON.parse(readFileSync(path.join(glyphmapDir, `${family}.json`), "utf8"));
    const unknown = names[family].filter((n) => glyphMap[n] === undefined);
    assert.deepEqual(unknown, [], `${family}: names not in its glyphmap — ${unknown.join(", ")}`);
  }
});

const MAX_SUBSET_RATIO = 0.1;

test("the subsets exist and are much smaller than the originals", () => {
  for (const family of ["Ionicons"] as const) {
    const subset = path.join(repoRoot, "assets", "fonts", `${family}.subset.ttf`);
    assert.ok(existsSync(subset), `${subset} is missing — run node scripts/fonts/build-icon-fonts.mjs`);
    const original = path.join(fontsDir, `${family}.ttf`);
    const ratio = statSync(subset).size / statSync(original).size;
    assert.ok(
      ratio < MAX_SUBSET_RATIO,
      `${family}.subset.ttf is ${(ratio * 100).toFixed(1)}% of the original, over the ` +
        `${MAX_SUBSET_RATIO * 100}% ceiling`
    );
  }
});

test("the shipped subset is the heavy one", () => {
  const font = readFileSync(path.join(repoRoot, "assets", "fonts", "Ionicons.subset.ttf"));
  assert.ok(font.includes(Buffer.from("Murlan heavy", "utf16le").swap16()), "thin icons — run python3 scripts/fonts/embolden-icons.py after the build");
});

// One resolver, not two. scripts/fonts/iconSubsetChars.mjs's `resolveValues` is what
// both builds the manifest and answers this — the guard asks it "did you
// resolve this expression", rather than judging the expression's shape on its
// own, so the two cannot drift apart the way two independently written
// regexes already have (twice, on this exact file). A name assembled some
// other way — a template string, concatenation, a call the resolver cannot
// follow, a computed index used directly in the prop — renders as a blank box
// on the web with no error anywhere, which is what this refuses instead.
test("no icon name is built at runtime", () => {
  const { unresolved } = analyzeIcons(repoRoot) as Analysis;
  assert.deepEqual(
    unresolved,
    [],
    `icon names the resolver cannot follow:\n${unresolved
      .map((u) =>
        u.family === null
          ? `${u.file}:${u.line}: ${u.expr} — an @expo/vector-icons import with no subset behind it`
          : `${u.file}:${u.line}: <${u.family} name={${u.expr}}>`
      )
      .join("\n")}`
  );
});

// The guard is only worth having if it can fail. Synthetic snippets, not real
// files: they prove the rejection path is live without waiting for the next
// regression to prove it by accident.
test("the resolver rejects a ternary between two names it cannot trace", () => {
  const bad = analyzeSnippet(
    'import Ionicons from "@expo/vector-icons/Ionicons";\n' +
      "function X() { return <Ionicons name={cond ? a : b} />; }"
  ) as Analysis;
  assert.equal(bad.unresolved.length, 1, "a ternary between two free identifiers must not resolve");

  const good = analyzeSnippet(
    'import Ionicons from "@expo/vector-icons/Ionicons";\n' +
      'function X() { return <Ionicons name={cond ? "home" : "star"} />; }'
  ) as Analysis;
  assert.deepEqual(good.unresolved, []);
  assert.deepEqual(good.Ionicons, ["home", "star"]);
});

// metro.config.js swaps the subset in on the module specifier, so the glyphs an
// aliased import draws come from the subset whether or not the subset was built
// with them.
test("the family is the one imported, not the one the tag is spelled", () => {
  const aliased = analyzeSnippet(
    'import Ion from "@expo/vector-icons/Ionicons";\n' +
      'function X() { return <Ion name="pause" />; }'
  ) as Analysis;
  assert.deepEqual(aliased.Ionicons, ["pause"]);
  assert.deepEqual(aliased.unresolved, []);

  const unimported = analyzeSnippet('function X() { return <Ionicons name="pause" />; }') as Analysis;
  assert.deepEqual(unimported.Ionicons, [], "a tag bound to nothing is not this family");

  const otherFamily = analyzeSnippet(
    'import MaterialIcons from "@expo/vector-icons/MaterialIcons";\n' +
      'function X() { return <MaterialIcons name="home" />; }'
  ) as Analysis;
  assert.equal(
    otherFamily.unresolved.length,
    1,
    "a family with no subset behind it must be reported, not skipped"
  );
});

test("the shipped subsets carry a glyph for every name the app renders", async () => {
  const chars = iconCharacters(repoRoot) as Record<string, string>;
  for (const family of ["Ionicons"] as const) {
    const wanted = [...chars[family]].map((c) => c.codePointAt(0) as number);
    assert.ok(wanted.length > 0, `${family}: the source scan found no icon characters at all`);

    const covered = await cmapCodepoints(readFileSync(path.join(repoRoot, "assets", "fonts", `${family}.subset.ttf`)));
    const missing = wanted.filter((cp) => !covered.has(cp)).map((cp) => cp.toString(16));
    assert.deepEqual(
      missing,
      [],
      `${family}.subset.ttf carries no glyph for U+${missing.join(", U+")} — ` +
        `run node scripts/fonts/build-icon-fonts.mjs`
    );
  }
});

test("the glyph map the web ships holds the names the app renders, and no more", () => {
  const { resolver } = createRequire(import.meta.url)(path.join(repoRoot, "metro.config.js"));
  const full = path.join(glyphmapDir, "Ionicons.json");
  const at = (platform: string) =>
    resolver.resolveRequest({ resolveRequest: () => ({ type: "sourceFile", filePath: full }) }, "x", platform).filePath;
  assert.deepEqual(
    JSON.parse(readFileSync(at("web"), "utf8")),
    iconGlyphs(repoRoot).Ionicons,
    "run node scripts/fonts/build-icon-fonts.mjs && python3 scripts/fonts/embolden-icons.py"
  );
  assert.equal(at("ios"), full);
});

test("no Feather font ships", () => {
  assert.equal(existsSync(path.join(repoRoot, "assets", "fonts", "Feather.subset.ttf")), false);
  const manifest = JSON.parse(readFileSync(path.join(repoRoot, "scripts", "fonts", "icon-subset.json"), "utf8"));
  assert.deepEqual(Object.keys(manifest), ["Ionicons"]);
  assert.equal(Object.keys(iconCharacters(repoRoot)).includes("Feather"), false);
  assert.doesNotMatch(readFileSync(path.join(repoRoot, "metro.config.js"), "utf8"), /Feather/);
});
