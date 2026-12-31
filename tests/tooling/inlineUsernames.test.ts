// The username filter reads digits as letters, so a name minted inline from the clock spells a
// refused word about twice in 100,000 runs and the test fails for nothing it tests.
// tests/e2e/helpers/uniqueUsername.ts mints names the filter accepts; this refuses the inline shapes.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

const REPO = path.resolve(import.meta.dirname, "..", "..");
const DIRS = ["tests/integration", "tests/soak"];

const CLOCK = /Date\.now\(\)/;
const SHAPES: [string, RegExp][] = [
  ["clock as base-36 text", /Date\.now\(\)\.toString\(/],
  ["clock remainder", /Date\.now\(\)\s*%/],
  ["clock in a username", /\b(connectAs|register|join|accountOn)\(|\busername\b|\b\w*[nN]ame\s*=/],
  ["clock-derived tag", /\b(tag|suffix)\s*=/],
];

function inlineBuilders(sources: [string, string][]): string[] {
  return sources.flatMap(([file, text]) =>
    text.split("\n").flatMap((line, i) => {
      if (!CLOCK.test(line)) return [];
      const shape = SHAPES.find(([, pattern]) => pattern.test(line));
      return shape ? [`${file}:${i + 1} (${shape[0]}): ${line.trim()}`] : [];
    })
  );
}

function sources(dir: string): [string, string][] {
  return readdirSync(path.join(REPO, dir))
    .filter((name) => name.endsWith(".ts"))
    .map((name) => [`${dir}/${name}`, readFileSync(path.join(REPO, dir, name), "utf8")]);
}

test("each inline shape is caught, and a clock-named schema is not a username", () => {
  const planted: [string, string][] = [
    ["a.ts", "const c = await connectAs(server, `ab_${tag}_${Date.now().toString(36)}_${n++}`);"],
    ["b.ts", "const host = await connectAs(remote, `own_${tag}_h${Date.now() % 1e6}`);"],
    ["c.ts", "const username = `fresh_${Date.now()}`;"],
    ["d.ts", "await register(first, `first_${`${Date.now()}`.slice(-8)}`);"],
    ["e.ts", "const suffix = `${Date.now()}`.slice(-8);"],
    ["f.ts", "const schema = `xinst_${Date.now()}_${Math.floor(Math.random() * 1e6)}`;"],
  ];
  assert.deepEqual(
    inlineBuilders(planted).map((hit) => hit.split(":")[0]),
    ["a.ts", "b.ts", "c.ts", "d.ts", "e.ts"]
  );
});

test("no test mints a username inline from the clock", () => {
  const scanned = DIRS.flatMap(sources);
  assert.ok(scanned.length >= 100, `only ${scanned.length} files were scanned: the directories moved`);
  assert.deepEqual(inlineBuilders(scanned), [], "mint the name with uniqueUsername (tests/e2e/helpers/uniqueUsername.ts)");
  const minting = scanned.filter(([, text]) => text.includes("uniqueUsername("));
  assert.ok(minting.length >= 30, `only ${minting.length} files mint through uniqueUsername: the helper was renamed or bypassed`);
});
