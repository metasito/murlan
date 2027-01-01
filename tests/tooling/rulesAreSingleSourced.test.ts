// tests/tooling/rulesAreSingleSourced.test.ts
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const RULES = "docs/agents/RULES.md";
const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const body = readFileSync(path.join(repoRoot, RULES), "utf8");

describe("every agent rule is written down exactly once", () => {
  test("the ruleset is short enough to be read", () => {
    const lines = body.split("\n").length;
    assert.ok(lines < 120, `${RULES} is ${lines} lines; a ruleset nobody finishes is not enforced (docs/adr/0019: free a line, do not raise the cap)`);
  });

  test("rules are numbered 1..N with no gap, a retired one kept as a placeholder", () => {
    const numbers = [...body.matchAll(/^(\d+)\.\s+(?:\*\*|\*\(retired\)\*\s*$)/gm)].map((m) => Number(m[1]));
    assert.ok(numbers.length >= 46, `${numbers.length} rules: a rule is retired in place, never deleted`);
    assert.deepEqual(numbers, numbers.map((_, i) => i + 1));
  });
});
