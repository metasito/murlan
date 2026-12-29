import { test } from "node:test";
import assert from "node:assert/strict";
import { cleanLog, failuresIn, judge } from "../../scripts/ci.mjs";

const check = (id: number, name: string, conclusion: string | null) => ({ id, name, conclusion, status: conclusion ? "completed" : "in_progress" });
const pr = { number: 7, state: "open", draft: false, mergeable: true };
const LINT = check(1, "Lint", "success");
const VERDICT = check(9, "Test verdict", "success");
const passed = { status: "completed", conclusion: "success" };
const going = { status: "in_progress", conclusion: null };
const head = { sha: "f7a0f0e7516913eb", pr, checks: [LINT, check(2, "iOS compiles", "skipped"), VERDICT], run: passed };

const CASES: [string, Partial<Parameters<typeof judge>[0]>, number, RegExp][] = [
  ["every check and the run passed", {}, 0, /^PR #7 mergeable \| head f7a0f0e75 \| 3 ok, 0 failed, 0 running/],
  ["no run and no checks", { checks: [], run: null }, 3, /not green/],
  ["another workflow's green check without a CI run", { run: null }, 3, /not green/],
  ["every reported check green while later jobs have none yet", { run: going }, 3, /still going/],
  ["a failure while others run", { checks: [LINT, check(3, "Unit", "failure"), check(4, "E2E", null)], run: going }, 1, /1 ok, 1 failed, 1 running/],
  ["a rerun that passed over its own failure", { checks: [check(5, "Lint", "success"), check(1, "Lint", "failure"), VERDICT] }, 0, /2 ok, 0 failed/],
  ["an open pull request whose verdict has not posted", { checks: [LINT] }, 3, /has not posted/],
  ["a head with no open pull request, which gets no verdict", { pr: null, checks: [LINT] }, 0, /green/],
  ["a run cancelled before any job reported", { checks: [], run: { status: "completed", conclusion: "cancelled" } }, 1, /cancelled/],
  ["a conflict, which no wait resolves", { pr: { ...pr, mergeable: false }, checks: [], run: null }, 1, /conflict/],
  ["a draft GitHub has not judged mergeable", { pr: { ...pr, draft: true, mergeable: null } }, 0, /draft, mergeability not computed/],
];

for (const [name, over, code, says] of CASES) {
  test(`${name}: exit ${code}`, () => {
    const verdict = judge({ ...head, ...over });
    assert.equal(verdict.code, code);
    assert.match(verdict.lines.join("\n"), says);
  });
}

const raw = (...lines: string[]) => "\uFEFF" + lines.map((l) => `2026-12-28T23:04:53.9442488Z ${l}`).join("\n");

test("a raw job log names its failing tests through timestamps, colour and Playwright's rule", () => {
  const log = raw(
    "\x1b[31mtest at tests/tooling/ciCommand.test.ts:9:5\x1b[39m",
    "✖ breaks (2.1ms)",
    "  1) [chromium] › tests/e2e/menuFit.spec.ts:3:1 › match-won ─────",
    "  1) [chromium] › tests/e2e/menuFit.spec.ts:3:1 › match-won ───────",
  );
  assert.deepEqual(failuresIn(cleanLog(log)).sort(), ["tests/e2e/menuFit.spec.ts › match-won", "tests/tooling/ciCommand.test.ts › breaks"]);
});

test("a log naming no test gives its error lines, else the line before it exited", () => {
  const exit = "##[error]Process completed with exit code 1.";
  assert.deepEqual(failuresIn(cleanLog(raw("noise", "##[error]over the 90s budget", exit))), ["over the 90s budget"]);
  assert.deepEqual(failuresIn(cleanLog(raw("noise", "2 problems", "", exit, "Post job cleanup."))), ["2 problems"]);
});
