// tests/tooling/glossaryWords.test.ts — no English a player reads uses a word CONTEXT.md retires: the app's catalogue,
// the public site, the legal texts and the store's listings. Comments, docs and tests are review's to judge.
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { trackedFiles } from "../helpers/trackedFiles.ts";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const read = (file: string) => readFileSync(path.join(repoRoot, file), "utf8");

/** Each group of what a player reads in English; `localeGlossary.test.ts` holds Italian and Albanian to their own words. */
const READ_BY_PLAYERS: Record<string, RegExp> = {
  "the app": /^locales\/en\.ts$/,
  "the web page and its install card": /^public\/(?:index\.html|manifest\.webmanifest)$/,
  "the permission texts": /^app\.json$/,
  "the public site": /^website\/en\/[^/]+\.(?:md|json)$/,
  "the legal texts": /^legal\/(?!README)[^/]+\.md$/,
  "the store listing": /^store\/(?:metadata|play)\/en-[A-Z]{2}\/[^/]+\.txt$/,
  "the store's pictures": /^store\/(?:posters|screenshots)\/captions\.json$/,
};

/** A captions file holds every language side by side; the others are ordinary words there. */
const inEnglish = (file: string) =>
  file.endsWith("/captions.json") ? JSON.stringify(JSON.parse(read(file)), (key, value) => (/^(?:it|sq)\b/.test(key) ? undefined : value), 1) : read(file);

const AVOID_LINE = /^_Avoid_:\s*(.*)$/;

/** Every _Avoid_ entry in CONTEXT.md; an entry with a bracketed note has a meaning elsewhere. */
function avoidEntries(context: string): { word: string; retired: boolean }[] {
  return context
    .split("\n")
    .flatMap((line) => AVOID_LINE.exec(line)?.[1].split(/,(?![^(]*\))/) ?? [])
    .map((entry) => entry.trim())
    .filter(Boolean)
    .map((entry) => ({ word: entry.replace(/\s*\(.*\)$/, ""), retired: !entry.includes("(") }));
}

const letter = (c: string) => (c.toLowerCase() === c.toUpperCase() ? c.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") : `[${c.toLowerCase()}${c.toUpperCase()}]`);

/** Matches the word with its inflections. An all-capitals word is an acronym and matches only in capitals. */
function wordPattern(word: string): RegExp {
  if (word === word.toUpperCase()) return new RegExp(`(?<![\\p{L}\\p{N}])${word}s?(?![\\p{L}\\p{N}])`, "gu");
  const body = [...word].map((c) => (/[\s-]/.test(c) ? "[\\s_-]?" : letter(c))).join("");
  return new RegExp(`(?<!\\p{L})${body}(?:s|es|d|ed|ing)?(?!\\p{Ll})`, "gu");
}

const findHits = (file: string, text: string, words: RegExp[]): string[] =>
  text.split("\n").flatMap((line, i) => words.flatMap((re) => [...line.matchAll(re)].map((m) => `${file}:${i + 1}: "${m[0]}" — ${line.trim().slice(0, 120)}`)));

describe("a word CONTEXT.md retires stays out of what a player reads", () => {
  const context = read("CONTEXT.md");
  const entries = avoidEntries(context);
  const retired = entries.filter((e) => e.retired).map((e) => e.word);

  test("every _Avoid_ line is read, and some of its words are retired", () => {
    const lines = context.split("\n").filter((l) => l.startsWith("_Avoid_:")).length;
    assert.ok(lines >= 1, "CONTEXT.md has no _Avoid_ lines to derive the words from");
    assert.ok(entries.length >= lines, "an _Avoid_ line parsed to no entries");
    assert.ok(retired.length >= 1, "no _Avoid_ entry is retired, so this guard checks nothing");
  });

  test("the matcher flags each retired word", () => {
    for (const word of retired) {
      for (const sample of [`Play a ${word} here`, `"key": "${word}"`]) assert.equal(findHits("x.txt", sample, [wordPattern(word)]).length, 1, `${word} unflagged in: ${sample}`);
    }
  });

  for (const [what, files] of Object.entries(READ_BY_PLAYERS)) {
    test(`${what} uses none`, () => {
      const texts = trackedFiles(repoRoot).filter((f) => files.test(f)).map((f) => [f, inEnglish(f)] as const);
      assert.ok(texts.some(([, text]) => text.trim().length > 200), `${files} reads almost nothing`);
      const hits = texts.flatMap(([f, text]) => findHits(f, text, retired.map(wordPattern)));
      assert.deepEqual(hits, [], `Retired words (CONTEXT.md § The game) — use the canonical term:\n${hits.join("\n")}`);
    });
  }
});
