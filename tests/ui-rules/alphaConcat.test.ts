import { test } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { clientSources } from "../helpers/sourceScan.ts";
import { withAlpha } from "../../lib/tokens.ts";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const CONCAT = /\+\s*["'`]#?[0-9a-fA-F]{2}["'`]|\$\{[^}]*\}[0-9a-fA-F]{2}(?![0-9a-zA-Z])/;

test("the scan refuses string-concatenated alpha", () => {
  assert.ok(CONCAT.test(`backgroundColor: color + "22"`));
  assert.ok(CONCAT.test("c: `${color}22`"));
  assert.ok(!CONCAT.test(`a: withAlpha(color, 0.13)`));
});

test("withAlpha tints an rgba token as well as a hex one", () => {
  assert.equal(withAlpha("rgba(240,234,214,0.75)", 0.13), "rgba(240,234,214,0.13)");
  assert.equal(withAlpha("#C9A84C", 0.5), "rgba(201,168,76,0.5)");
});

test("no source appends hex alpha to a colour: use withAlpha", () => {
  const hits: string[] = [];
  let scanned = 0;
  for (const [file, text] of clientSources(repoRoot)) {
    scanned += 1;
    text.split("\n").forEach((line, i) => {
      if (CONCAT.test(line)) hits.push(`${file}:${i + 1}`);
    });
  }
  assert.ok(scanned > 50, `scan read ${scanned} client source files; expected more than 50`);
  assert.deepEqual(hits, []);
});
