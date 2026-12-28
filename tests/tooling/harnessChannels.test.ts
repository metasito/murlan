// tests/tooling/harnessChannels.test.ts — every channel lib/harnessChannels.ts registers has a
// screen writing it. The known-channel guard refuses a key the registry lacks and
// tests/e2e/helpers/selectors.ts reads the registry, so what is left is reachability: a channel
// no screen writes any more makes every selector built on it match nothing.
import { test } from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { blankCommentsAndStrings, jsxTags, sourcesUnder } from "../helpers/sourceScan.ts";
import { CHANNELS, type Channel } from "../../lib/harnessChannels.ts";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");

/**
 * `dataSet` reaches the DOM through react-native-web's `hyphenateString`, which is
 * `/[A-Z]/g` replaced by `-` plus the lowercase letter
 * (`modules/createDOMProps/index.js:19-25`). This mirrors it.
 */
const attributeFor = (key: string) => `data-${key.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}`;

const WRITER = /(?:harnessState\(|dataSet=\{|dataSet:)\s*\{([^}]*)\}/g;

const SPREAD_CONSTANT = /const\s+(\w+)\s*=\s*(\{\s*dataSet:\s*\{[^}]*\})/g;

const keysIn = (code: string) => [...code.matchAll(WRITER)].flatMap((m) => [...m[1].matchAll(/(?:^|,)\s*(\w+)\s*:/g)].map((k) => k[1]));

/** The channel keys the JSX tags of `sources` write, a constant holding a `dataSet` counting only where a tag spreads it. */
function written(sources: string[]): Set<string> {
  const code = sources.map(blankCommentsAndStrings);
  const constants = new Map(code.flatMap((text) => [...text.matchAll(SPREAD_CONSTANT)].map((m) => [m[1], keysIn(m[2])] as const)));
  const tags = code.flatMap((text) => jsxTags(text)).filter((tag) => !tag.isClose);
  return new Set(tags.flatMap(({ text }) => [...keysIn(text), ...[...text.matchAll(/\{\s*\.\.\.(\w+)\s*\}/g)].flatMap((m) => constants.get(m[1]) ?? [])]));
}

test("each channel is the attribute react-native-web renders its key as", () => {
  for (const [key, attribute] of Object.entries(CHANNELS)) assert.equal(attribute, attributeFor(key), key);
});

test("every registered channel has a screen writing it", () => {
  const writes = written(sourcesUnder(repoRoot, ["app", "components"], /\.tsx?$/).map(([, text]) => text));
  assert.ok(writes.size > 0, "no screen writes a harness channel at all, so the scan reads nothing");
  const unwritten = (Object.keys(CHANNELS) as Channel[]).filter((key) => !writes.has(key));
  assert.deepEqual(unwritten, [], "nothing writes these any more, so every selector built on them matches nothing");
});

test("the scan sees a channel written as a dataSet prop, a dataSet property, a harnessState call and a spread constant", () => {
  const keys = (...sources: string[]) => [...written(sources)];
  assert.deepEqual(keys("<View dataSet={{ tableState: a, dealing: String(b) }} />"), ["tableState", "dealing"]);
  assert.deepEqual(keys("<View {...({ dataSet: { seatLit: String(lit) } } as ViewProps)} />"), ["seatLit"]);
  assert.deepEqual(keys("<View {...harnessState({ handState: label })}>"), ["handState"]);
  assert.deepEqual(keys('// <View dataSet={{ lit: "x" }} />\n<View />'), []);
  const constant = 'export const IS_KEY = { dataSet: { key: "" } } as ViewProps;';
  assert.deepEqual(keys(constant, "<View {...IS_KEY} />"), ["key"]);
  assert.deepEqual(keys(constant, "<View {...OTHER} />"), []);
});

const SELECTORS = "tests/e2e/helpers/selectors.ts";

/** Every place under tests/e2e/ that spells a channel's attribute instead of reading selectors.ts. */
function handWritten(files: [string, string][]): string[] {
  const attributes = Object.values(CHANNELS);
  return files.flatMap(([rel, source]) =>
    rel === SELECTORS
      ? []
      : source
          .split("\n")
          .flatMap((line, i) => (attributes.some((a) => new RegExp(`\\b${a}\\b`).test(line)) ? [`${rel}:${i + 1}`] : [])),
  );
}

test("no browser spec spells a channel's attribute outside selectors.ts", () => {
  const files = sourcesUnder(repoRoot, ["tests/e2e"]);
  assert.ok(files.some(([rel]) => rel === SELECTORS), "the scan never reached selectors.ts, so it read nothing");
  assert.deepEqual(handWritten(files), [], "read these through tests/e2e/helpers/selectors.ts, which builds them from CHANNELS");
});

test("the spelling check sees a hand-written channel, and nothing in selectors.ts", () => {
  const spec = path.posix.join("tests", "e2e", "plant.spec.ts");
  assert.deepEqual(handWritten([[spec, 'const ok = 1;\nel.getAttribute("data-seat-lit");']]), [`${spec}:2`]);
  assert.deepEqual(handWritten([[SELECTORS, 'const z = "[data-hand-state]";']]), []);
  assert.deepEqual(handWritten([[spec, 'const s = "[data-testid=x] [data-side=top]";']]), []);
});
