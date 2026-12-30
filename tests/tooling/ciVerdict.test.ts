import { test, describe } from "node:test";
import assert from "node:assert/strict";
import {
  decideVerdict,
  failingTestIds,
  type JobRow,
} from "../../tools/ci/ciVerdict.ts";
import { createRequire } from "node:module";

const jestProjects: string[] = createRequire(import.meta.url)("../../jest.config.js").projects.map(
  (p: { displayName: string }) => p.displayName,
);

const job = (name: string, conclusion: string | null, steps: number, over: Partial<JobRow> = {}): JobRow => ({ name, conclusion, steps, ...over });
const done = (conclusion: string | null) => ({ databaseId: 7, conclusion, status: "completed" });

const LINT = job("Lint", "success", 9, { id: 1 });
const GATE = job("CI gate", "failure", 3, { failedSteps: ["Every job passed or was skipped by scope"] });

const RED = { pass: false, infrastructure: false, waiting: false, failedStep: undefined as string | undefined };
const INFRASTRUCTURE = { ...RED, infrastructure: true };

/**
 * Infrastructure sends no fix round; a red names the job one is sent after. Every shape here is one
 * a run really took.
 */
const VERDICTS: [what: string, run: Parameters<typeof decideVerdict>[0], jobs: JobRow[], want: typeof RED, says?: RegExp][] = [
  ["a successful run passes", done("success"), [], { ...RED, pass: true }],
  ["no run at all fails closed", undefined, [], { ...INFRASTRUCTURE }, /no run/],
  ["a run still going is waited for, not budgeted as a failure", { ...done(null), status: "in_progress" }, [], { ...RED, waiting: true }],
  ["a run that failed to start is no pass", done("startup_failure"), [], RED],
  ["a completed run with no conclusion is no pass", done(null), [], RED],

  ["the failed job is named", done("failure"), [LINT, job("Browser tests", "failure", 6)], { ...RED, failedStep: "Browser tests" }],
  ["a job skipped by its gate is no evidence", done("failure"), [job("Android compiles", "skipped", 0), job("Typecheck and tests", "failure", 9)], { ...RED, failedStep: "Typecheck and tests" }],
  ["a failed job that ran no steps is infrastructure, past a skipped one", done("failure"), [job("Android compiles", "skipped", 0), job("scope", "failure", 0)], { ...INFRASTRUCTURE, failedStep: "scope" }],
  ["a red that cancelled a sibling before its first step is still that red", done("failure"), [job("Browser test report", "cancelled", 0), job("Secret scan", "failure", 8)], { ...RED, failedStep: "Secret scan" }],
  ["a stepless job that was cancelled is not a runner failure", done("failure"), [job("Browser test report", "cancelled", 0)], RED],
  ["a job that never started is not a runner failure", done("failure"), [job("Lint", null, 0)], RED],

  ["a cancelled run says nothing, whatever its unstarted jobs report", done("cancelled"), [job("Lint", null, 0), job("iOS compiles", "cancelled", 12)], INFRASTRUCTURE, /cancelled/],
  ["a cancelled run with a red job hands the red back", done("cancelled"), [job("Native tests", "failure", 8), job("iOS compiles", "cancelled", 12)], { ...RED, failedStep: "Native tests" }],

  ["the gate is never the job a red run names", done("failure"), [GATE, job("Lint", "failure", 5)], { ...RED, failedStep: "Lint" }],
  ["the gate does not turn a cancelled run red", done("cancelled"), [job("Native tests 1/2", "cancelled", 4), GATE], INFRASTRUCTURE, /cancelled/],
  ["the gate red alone is the diff's red", done("failure"), [LINT, job("Browser tests", "skipped", 0), GATE], { ...RED, failedStep: "CI gate" }],

  ["a job past its own timeout-minutes is red", done("failure"), [LINT, job("iOS compiles", "cancelled", 12, { timedOut: true })], { ...RED, failedStep: "iOS compiles" }, /timeout-minutes/],
  ["a job that failed outranks one that timed out", done("failure"), [job("Typecheck and tests", "cancelled", 13, { timedOut: true }), job("Browser tests 1/4", "failure", 11)], { ...RED, failedStep: "Browser tests 1/4" }],
];

describe("decideVerdict", () => {
  for (const [what, run, jobs, want, says] of VERDICTS) {
    test(what, () => {
      const v = decideVerdict(run, jobs);
      const got = { pass: v.pass, infrastructure: !!v.infrastructure, waiting: !!v.waiting, failedStep: v.failedStep };
      assert.deepEqual(got, want, v.reason);
      assert.equal(v.runId, run?.databaseId);
      if (says) assert.match(v.reason, says);
    });
  }
});

describe("failing test ids from a CI log", () => {
  test("a Playwright failure names its file and title, line:col dropped, retries de-duplicated", () => {
    const log = [
      "  1) [chromium] › tests/e2e/accountRecovery.spec.ts:9:5 › account recovery — verify a fresh address, then reset a forgotten password ",
      "",
      "    Error: no console errors/warnings during account recovery",
      "",
      "    Retry #1 ───────────────────────────────────────────────────────────────────────────────────────",
      "",
      "    Error: no console errors/warnings during account recovery",
      "",
      "  1 failed",
      "    [chromium] › tests/e2e/accountRecovery.spec.ts:9:5 › account recovery — verify a fresh address, then reset a forgotten password ",
      "  26 passed (3.6m)",
    ].join("\n");
    assert.deepEqual(failingTestIds(log), [
      "tests/e2e/accountRecovery.spec.ts › account recovery — verify a fresh address, then reset a forgotten password",
    ]);
  });

  test("a test Playwright's one retry saved is not named beside the one that failed", () => {
    const at = (file: string) => `[chromium] › tests/e2e/${file}.spec.ts:9:5 › holds`;
    const log = [`  1) ${at("broken")} ─────`, "    Error: x", `  2) ${at("saved")} ─────`, "    Error: y", "  1 failed", `    ${at("broken")} ───`, "  1 flaky", `    ${at("saved")} ───`, "  26 passed (3.6m)"].join("\n");
    assert.deepEqual([...new Set(failingTestIds(log).map((id) => id.replace(/ ─+$/, "")))], ["tests/e2e/broken.spec.ts › holds"]);
  });

  test("a node:test failure (spec reporter) names its file and the failing test", () => {
    const log = [
      "✖ failing tests:",
      "",
      "test at tests/ui-rules/i18n.test.ts:635:3",
      "✖ every error code the server can emit has a server.* key (11.81613ms)",
      "  AssertionError [ERR_ASSERTION]: these codes have no server.* translation: NO_LIVE_GAME",
      "",
      "test at tests/ui-rules/reactCompiler.test.ts:176:1",
      "✖ every screen and component compiles with no bailouts (12178.66072ms)",
      "  AssertionError [ERR_ASSERTION]: the React Compiler silently skipped these.",
    ].join("\n");
    assert.deepEqual(failingTestIds(log), [
      "tests/ui-rules/i18n.test.ts › every error code the server can emit has a server.* key",
      "tests/ui-rules/reactCompiler.test.ts › every screen and component compiles with no bailouts",
    ]);
  });

  test("a jest failure names its file once, and never a project name jest.config.js declares", () => {
    assert.ok(jestProjects.length > 0, "jest.config.js declares no projects: this test no longer checks anything");
    const log = ["", ...jestProjects.map((name) => `${name} `)].flatMap((name) => [
      `FAIL ${name}tests/native/x.test.tsx`,
      `FAIL ${name}tests/native/y.test.tsx (5.2 s)`,
    ]);
    assert.deepEqual(failingTestIds(log.join("\n")), ["tests/native/x.test.tsx", "tests/native/y.test.tsx"]);
  });

  test("a log with no failures names none, a TAP-shaped line included", () => {
    const log = [
      "  ✓  27 [chromium] › tests/e2e/reconnect.spec.ts:21:5 › online — a dropped connection says so, and the table comes back (33.5s)",
      "  28 passed (1.2m)",
      "not ok 3 - a line from some other reporter",
    ].join("\n");
    assert.deepEqual(failingTestIds(log), []);
  });
});
