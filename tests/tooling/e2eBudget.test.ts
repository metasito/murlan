import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";

import BudgetReporter, { committedTimings, overBudget, RATIO, SLACK_S } from "../../tools/suites/browser/e2e-budget.mjs";
import { HARD_FACTOR } from "../../tools/suites/hardFactor.mjs";

const repoRoot = path.resolve(import.meta.dirname, "..", "..");
const testDir = path.join(repoRoot, "tests", "e2e");

test("a spec past twice its measured time plus the slack is named; one within it is not", () => {
  assert.deepEqual(overBudget({ "slow.spec.ts": 71, "fine.spec.ts": 69, "new.spec.ts": 999 }, { "slow.spec.ts": 20, "fine.spec.ts": 20 }), [
    { file: "slow.spec.ts", seconds: 71, budget: 70 },
  ]);
});

test("the budget cannot be loosened past twice the measurement and half a minute", () => {
  assert.ok(RATIO <= 2 && SLACK_S <= 30, `RATIO ${RATIO}, SLACK_S ${SLACK_S}`);
});

function run(durations: Record<string, number[]>, status = "passed", skipped: string[] = []) {
  const reporter = new BudgetReporter();
  reporter.onBegin({ projects: [{ testDir }] });
  for (const [file, list] of Object.entries(durations)) {
    list.forEach((duration, i) => {
      const s = skipped.includes(file) ? "skipped" : "passed";
      reporter.onTestEnd({ id: `${file}#${i}`, location: { file: path.join(testDir, file) } }, { status: s, duration });
    });
  }
  const prior = process.env.CI;
  process.env.CI = "1";
  const write = process.stdout.write;
  let out = "";
  process.stdout.write = ((chunk: string) => ((out += chunk), true)) as typeof process.stdout.write;
  try {
    const verdict = reporter.onEnd({ status });
    return { verdict, out };
  } finally {
    process.stdout.write = write;
    if (prior === undefined) delete process.env.CI;
    else process.env.CI = prior;
  }
}

const timings = committedTimings();
const [priced, seconds] = Object.entries(timings)[0]!;

test("a spec over its budget warns by name and leaves the shard green", () => {
  const ms = (seconds * RATIO + SLACK_S + 5) * 1000;
  const { verdict, out } = run({ [priced]: [ms / 2, ms / 2] });
  assert.equal(verdict, undefined);
  assert.match(out, new RegExp(`::warning::${priced.replace(/\./g, "\\.")} took`));
});

test("the reporter fails a green shard whose spec took over HARD_FACTOR times its budget, and names it", () => {
  const ms = ((seconds * RATIO + SLACK_S) * HARD_FACTOR + 5) * 1000;
  const { verdict, out } = run({ [priced]: [ms / 2, ms / 2] });
  assert.deepEqual(verdict, { status: "failed" });
  assert.match(out, new RegExp(`::error::${priced.replace(/\./g, "\\.")} took`));
  assert.ok(HARD_FACTOR <= 3, `HARD_FACTOR ${HARD_FACTOR}`);
});

test("a retried test is charged its slowest attempt, not every attempt", () => {
  const budgetMs = (seconds * RATIO + SLACK_S) * 1000;
  const retried = (first: number, retry: number) => {
    const reporter = new BudgetReporter();
    reporter.onBegin({ projects: [{ testDir }] });
    const t = { id: "retried", location: { file: path.join(testDir, priced) } };
    reporter.onTestEnd(t, { status: "failed", duration: first, retry: 0 });
    reporter.onTestEnd(t, { status: "passed", duration: retry, retry: 1 });
    return reporter.ms[priced];
  };
  assert.equal(retried(budgetMs * 0.6, budgetMs * 0.7), budgetMs * 0.7);
  assert.equal(retried(budgetMs * 1.1, budgetMs * 0.2), budgetMs * 1.1);
});

test("a test a helper declares is charged to the spec file that calls the helper", () => {
  const reporter = new BudgetReporter();
  reporter.onBegin({ projects: [{ testDir }] });
  const fileSuite = { type: "file", location: { file: path.join(testDir, priced) } };
  const declared = { location: { file: path.join(testDir, "helpers", "grid.ts") }, parent: { type: "describe", parent: fileSuite } };
  reporter.onTestEnd(declared, { status: "passed", duration: 1 });
  assert.deepEqual(Object.keys(reporter.ms), [priced]);
});

test("the reporter leaves a spec within budget, a skipping spec and an already red run alone", () => {
  assert.equal(run({ [priced]: [seconds * 1000] }).verdict, undefined);
  assert.equal(run({ [priced]: [1e9] }, "passed", [priced]).verdict, undefined);
  assert.equal(run({ [priced]: [1e9] }, "failed").verdict, undefined);
});

test("CI runs the budget", () => {
  const config = readFileSync(path.join(testDir, "playwright.config.ts"), "utf8");
  assert.match(config, /process\.env\.CI\s*\?\s*\[[^\n]*tools\/suites\/browser\/e2e-budget\.mjs/);
});

test("a blocking spec is retried once in CI and never here, and its failure keeps its trace", () => {
  const config = readFileSync(path.join(testDir, "playwright.config.ts"), "utf8");
  assert.match(config, /^ {2}retries: process\.env\.CI \? 1 : 0,$/m);
  assert.match(config, /^ {4}trace: "retain-on-failure",$/m);
});

test("timings.json prices enough of the suite for the budget to mean something", () => {
  assert.ok(Object.keys(timings).length >= 40, `only ${Object.keys(timings).length} specs are priced`);
});
