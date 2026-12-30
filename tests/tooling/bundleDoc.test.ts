// tests/tooling/bundleDoc.test.ts — docs/engineering/BUNDLE.md's sizes are installed sizes, which vary with the
// install, so only the names in it are held to package.json.
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const committed = readFileSync(path.join(ROOT, "docs", "engineering", "BUNDLE.md"), "utf8");

describe("docs/engineering/BUNDLE.md", () => {
  test("the dependency and notes sections are present, not regenerated away", () => {
    assert.match(committed, /## Production dependencies/);
    assert.ok(committed.split("\n").filter((l) => /^\| [^|]+ \| [\d.]+ (KB|MB) \|$/.test(l)).length >= 40);
    assert.match(committed, /## Notes/);
    assert.match(committed, /bundle:budget/);
  });

  test("the dependency names are exactly package.json's production dependencies", () => {
    const pkg = JSON.parse(readFileSync(path.join(ROOT, "package.json"), "utf8"));
    const section = committed.slice(committed.indexOf("## Production dependencies"));
    const named = [...section.matchAll(/^\| ([^|]+?) \| [\d.]+ (?:KB|MB) \|$/gm)].map((m) => m[1].trim());
    assert.deepEqual(named.sort(), Object.keys(pkg.dependencies).sort());
  });
});
