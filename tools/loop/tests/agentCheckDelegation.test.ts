// tools/loop/tests/agentCheckDelegation.test.ts
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { STEPS, LOCAL, DELEGATED, byName, cmd } from "../check-steps.mjs";

type Step = { name: string; args: string[]; where: "local" | "ci"; job?: string; ci?: string };
const steps = STEPS as Step[];
const delegated = DELEGATED as Step[];

const raw = readFileSync(".github/workflows/ci.yml", "utf8");
// A command named in a comment is not a command anything runs.
const ci = raw.replace(/^\s*#.*$/gm, "");

const runs = (command: string) =>
  new RegExp(`(?:^|\\s)${command.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?=\\s|$)`, "m").test(ci);

describe("a check delegated to CI is a check CI runs", () => {
  for (const step of delegated) {
    test(`ci.yml runs \`${cmd(step)}\``, () => {
      assert.ok(runs(step.ci ?? cmd(step)), `${cmd(step)} is delegated to ci.yml but no step there runs it`);
    });

    test(`ci.yml defines the \`${step.job}\` job`, () => {
      assert.ok(
        new RegExp(`^  ${step.job}:$`, "m").test(ci),
        `check-steps.mjs sends ${step.name} to a job "${step.job}" that ci.yml does not define`
      );
    });
  }

  test("every step declares where it runs, and a delegated one names its job", () => {
    for (const s of steps) {
      assert.ok(s.where === "local" || s.where === "ci", `${s.name} has no where`);
      if (s.where === "ci") assert.ok(s.job, `${s.name} is delegated but names no job`);
    }
  });

  // Without this, "everything is delegated" passes every assertion above while checking nothing.
  test("both sides of the split are non-empty", () => {
    assert.ok(LOCAL.length > 0, "no step runs before the push");
    assert.ok(delegated.length > 0, "nothing is delegated, so this guard proves nothing");
  });

  test("the match would catch a delegated command CI does not run", () => {
    assert.equal(runs("npm run definitely-not-a-real-script"), false);
    assert.equal(/npm run verify/.test(raw) && runs("npm run verify"), false);
  });
});

describe("the verdict says what it stands for", () => {
  test("the verdict never prints a bare PASS", () => {
    // A word in a comment is not a word anything prints, and its quotes derail the scan below.
    const src = readFileSync(new URL("../agent-check.mjs", import.meta.url), "utf8")
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/^\s*\/\/.*$/gm, "");
    for (const m of src.matchAll(/["'`][^"'`]*\bPASS\b[^"'`]*["'`]/g)) {
      assert.match(m[0], /LOCAL PASS/, `${m[0]} is a pass a reader will take for the whole suite`);
    }
  });

  test("the verdict says how many suites it did not run", () => {
    assert.ok(DELEGATED.length > 0);
    assert.equal(byName("test:native")?.where, "ci");
    assert.equal(byName("native:related")?.where, "local");
    assert.equal(byName("native:related")?.after, true);
    assert.equal(byName("native:related")?.job, "native");
    assert.equal(byName("test")?.where, "ci");
    assert.equal(byName("node:related")?.where, "local");
    assert.equal(byName("node:related")?.job, "verify");
    assert.equal(byName("lint")?.where, "local");
    assert.equal(byName("nope"), undefined);
  });
});
