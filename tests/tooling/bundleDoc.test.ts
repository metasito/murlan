// tests/tooling/bundleDoc.test.ts — docs/BUNDLE.md sat at 247 files / 9.23 MB
// while the tree grew to 269 / 15 MB, sharp copies included: a snapshot
// nobody regenerates is a claim nobody checked. The assets section is a pure
// function of the tree, so it is drift-checked exactly; the dependency
// section is installed size, which varies with the install, so it is floored
// (present, non-empty) rather than compared byte for byte.
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { assetSection, generatedAssetSection } from "../../scripts/bundle-report.mjs";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const committed = readFileSync(path.join(ROOT, "docs", "BUNDLE.md"), "utf8");

describe("docs/BUNDLE.md", () => {
  test("its assets section is what the generator makes of the tree today", () => {
    assert.equal(assetSection(committed), generatedAssetSection());
  });

  test("the floor: the section names real files and a real total", () => {
    const section = assetSection(committed);
    assert.match(section, /Total: \*\*[\d.]+ MB\*\* across [1-9]\d\d files\./);
    assert.ok(section.split("\n").filter((l) => l.startsWith("| assets/")).length >= 200);
    assert.match(section, /assets\/images\/table\/sharp\//);
  });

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

  test("assetSection refuses a doc with no assets section", () => {
    assert.throws(() => assetSection("# nothing here\n"), /assets section/);
    assert.throws(() => assetSection(""), /assets section/);
  });
});
