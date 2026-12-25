// tools/loop/tests/ciVerdict.test.ts
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import {
  ciProgress,
  decideVerdict,
  failedLogArgs,
  failingTestIds,
  ghExecOptions,
  readLandingState,
  stripLogPrefix,
  type JobRow,
} from "../ciVerdict.ts";
import * as budgetGate from "../../ci/budget-gate.mjs";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { ciCall, landingAnswer, restJobs, restRun } from "./helpers/restCi.ts";

const jestProjects: string[] = createRequire(import.meta.url)("../../../jest.config.js").projects.map(
  (p: { displayName: string }) => p.displayName,
);

const job = (name: string, conclusion: string | null, steps: number, over: Partial<JobRow> = {}): JobRow => ({ name, conclusion, steps, ...over });
const done = (conclusion: string | null) => ({ databaseId: 7, conclusion, status: "completed" });

const LINT = job("Lint", "success", 9, { id: 1 });
const GATE = job("CI gate", "failure", 3, { failedSteps: ["Every job passed or was skipped by scope"] });
const FINDING = "No test file this pull request touches ran over its budget";
const budget = (step: string) => [job("Native tests 1/2", "success", 9), job("Timing budget", "failure", 4, { failedSteps: [step] }), GATE];

const RED = { pass: false, infrastructure: false, waiting: false, appearing: false, failedStep: undefined as string | undefined };
const INFRASTRUCTURE = { ...RED, infrastructure: true };

/**
 * Infrastructure sends no fix round; a red names the job one is sent after. Every shape here is one
 * a run really took.
 */
const VERDICTS: [what: string, run: Parameters<typeof decideVerdict>[0], jobs: JobRow[], want: typeof RED, says?: RegExp][] = [
  ["a successful run passes", done("success"), [], { ...RED, pass: true }],
  ["no run at all fails closed, on the wait of its own that one never appearing needs", undefined, [], { ...INFRASTRUCTURE, appearing: true }, /no run/],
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

  ["a timing budget that could not read its lists is infrastructure", done("failure"), budget(budgetGate.UNREAD_STEP), { ...INFRASTRUCTURE, failedStep: "Timing budget" }, /over-budget lists/],
  ["a timing budget's finding is the diff's red", done("failure"), budget(FINDING), { ...RED, failedStep: "Timing budget" }],

  ["a job past its own timeout-minutes is red", done("failure"), [LINT, job("iOS compiles", "cancelled", 12, { timedOut: true })], { ...RED, failedStep: "iOS compiles" }, /timeout-minutes/],
  ["a job that failed outranks one that timed out", done("failure"), [job("Typecheck and tests", "cancelled", 13, { timedOut: true }), job("Browser tests 1/4", "failure", 11)], { ...RED, failedStep: "Browser tests 1/4" }],
];

describe("decideVerdict", () => {
  for (const [what, run, jobs, want, says] of VERDICTS) {
    test(what, () => {
      const v = decideVerdict(run, jobs);
      const got = { pass: v.pass, infrastructure: !!v.infrastructure, waiting: !!v.waiting, appearing: !!v.appearing, failedStep: v.failedStep };
      assert.deepEqual(got, want, v.reason);
      assert.equal(v.runId, run?.databaseId);
      if (says) assert.match(v.reason, says);
    });
  }

  test("the step that marks unread lists is one budget-gate.mjs names", () => {
    assert.ok(budgetGate.UNREAD_STEP, "budget-gate.mjs names no reading step");
  });
});

// A browser-test job's failed log runs to several megabytes; past the buffer it is unreadable.
test("gh is given a buffer big enough for a failed job's log", () => {
  const { maxBuffer } = ghExecOptions();
  assert.ok(typeof maxBuffer === "number" && maxBuffer > 1024 * 1024, `maxBuffer is ${maxBuffer}; Node's default is 1MB`);
});

test("a log line loses its job, step and timestamp, and a line without them is untouched", () => {
  assert.equal(stripLogPrefix("Browser tests	Browser tests	2026-08-26T02:24:03.9111584Z     Error: clipped at the cap"), "    Error: clipped at the cap");
  for (const line of ["", "    at Object.<anonymous>", "Error: plain", "a	b	c"]) assert.equal(stripLogPrefix(line), line);
});

describe("a red gate, read with its run's jobs, annotations and log", () => {
  const RUN = 40;
  type Said = { conclusion?: string; failedLog?: string; jobLog?: string; annotations?: Record<number, string[]> };
  const read = (jobs: JobRow[], { conclusion = "failure", failedLog = "", jobLog = "", annotations = {} }: Said = {}) => {
    const asked: string[][] = [];
    const gate = { name: "CI gate", status: "COMPLETED", conclusion: "FAILURE", detailsUrl: `https://github.com/o/r/actions/runs/${RUN}/job/1` };
    const gh = (args: string[]) => {
      asked.push(args);
      const landing = landingAnswer(args, { headRefOid: "h", state: "OPEN", statusCheckRollup: [gate] });
      if (landing !== null) return landing;
      const call = ciCall(args);
      if (call?.kind === "run") return JSON.stringify(restRun({ databaseId: RUN, status: "completed", conclusion, headSha: "h" }));
      if (call?.kind === "annotations") return JSON.stringify((annotations[call.id!] ?? []).map((message) => ({ message })));
      if (args.includes("--log-failed")) return failedLog;
      if (args.includes("--log")) return jobLog;
      return JSON.stringify(restJobs(jobs));
    };
    return { v: readLandingState("o/r", 1, gh, Date.now() + 60_000).ci, asked };
  };
  const at = (name: string, step: string, text: string) => `${name}\t${step}\t2026-09-21T22:20:01.0000000Z ${text}`;

  const COLLECT = "Collect every shard's report";
  const report = (step: string) => job("Browser test report", "failure", 9, { id: 2, failedSteps: [step] });
  const tests = (conclusion: string) => job("Typecheck and tests", conclusion, 13, { id: 3, failedSteps: conclusion === "failure" ? ["Test"] : [] });

  test("the gate red alone hands over its own log, which names the job it saw fail", () => {
    const failedLog = at("CI gate", "Every job passed or was skipped by scope", "Native tests 2/2: cancelled");
    const { v } = read([LINT, GATE], { failedLog });
    assert.equal(v.pass, false);
    assert.notEqual(v.infrastructure, true);
    assert.equal(v.failedStep, "CI gate");
    assert.deepEqual(v.logArgs, ["run", "view", String(RUN), "--repo", "o/r", "--log-failed"]);
    assert.match(v.output ?? "", /Native tests 2\/2: cancelled/);
  });

  // A job past its timeout and one a newer push cancelled both read `cancelled`; only the annotation
  // differs, and `--log-failed` prints nothing for either.
  test("a job stopped by its own timeout-minutes hands over that job's own log", () => {
    const { v } = read([LINT, tests("cancelled")], {
      conclusion: "cancelled",
      jobLog: "Install postgresql-client\n##[error]The operation was canceled.",
      annotations: { 3: ["The job has exceeded the maximum execution time of 20m0s", "The operation was canceled."] },
    });
    assert.equal(v.pass, false);
    assert.notEqual(v.infrastructure, true);
    assert.equal(v.failedStep, "Typecheck and tests");
    assert.match(v.reason, /timeout-minutes/);
    assert.match(v.output ?? "", /Install postgresql-client/);
    assert.deepEqual(v.logArgs, ["run", "view", "--job", "3", "--repo", "o/r", "--log"]);
  });

  test("a run cancelled by a newer push is infrastructure, its annotations read", () => {
    const { v, asked } = read([LINT, tests("cancelled")], {
      conclusion: "cancelled",
      annotations: { 3: ["Canceling since a higher priority waiting request for ci-CI-refs/pull/1323/merge exists"] },
    });
    assert.ok(asked.some((a) => ciCall(a)?.kind === "annotations" && ciCall(a)?.id === 3));
    assert.equal(v.infrastructure, true);
    assert.equal(v.failedStep, undefined);
  });

  test("a failed job's log is asked of the run, though another timed out", () => {
    const jobs = [job("Typecheck and tests", "cancelled", 13, { id: 1, timedOut: true }), job("Browser tests 1/4", "failure", 11, { id: 2 })];
    assert.deepEqual(failedLogArgs("o/r", 9, jobs, "Browser tests 1/4"), ["run", "view", "9", "--repo", "o/r", "--log-failed"]);
  });

  const SHUTDOWN = "The runner has received a shutdown signal. This can happen when the runner service is stopped, or a manually started runner is canceled.";
  // GitHub's own words name the workflow starving the runner as a cause, which a diff can be.
  const LOST = "The hosted runner: GitHub Actions 12 lost communication with the server. Anything in your workflow that terminates the runner process, starves it for CPU/Memory, or blocks its network access can cause this error.";
  const EGRESS = "HTTP 503: Egress is over the account limit";
  const UPLOAD = "Upload playwright-report again after a failed attempt";
  const REPORT = "Browser test report";

  const OUTSIDE: [what: string, jobs: JobRow[], said: Said, infrastructure: boolean, failedStep: string][] = [
    ["a runner GitHub shut down mid-job is infrastructure", [LINT, tests("failure")], { annotations: { 3: [SHUTDOWN] } }, true, "Typecheck and tests"],
    ["a runner that lost communication is still the diff's red", [LINT, tests("failure")], { annotations: { 3: [LOST] } }, false, "Typecheck and tests"],
    ["a shut-down runner beside a genuine red hands back the red", [tests("failure"), job("Lint", "failure", 9, { id: 1 })], { annotations: { 3: [SHUTDOWN] } }, false, "Lint"],
    ["an artifact download storage answered 5xx is infrastructure", [LINT, report(COLLECT)], { failedLog: at(REPORT, COLLECT, EGRESS) }, true, REPORT],
    [
      "an artifact upload storage answered 5xx is infrastructure",
      [LINT, report(UPLOAD)],
      { failedLog: at(REPORT, UPLOAD, "Error: Failed to CreateArtifact: Received non-retryable error: Failed request: (500) Internal Server Error") },
      true,
      REPORT,
    ],
    ["an artifact step that failed for any other reason is the diff's red", [LINT, report(COLLECT)], { failedLog: at(REPORT, COLLECT, "no valid artifacts found to download") }, false, REPORT],
    ["a 5xx under a step that moves no artifact is the diff's red", [LINT, report("Every shard reported")], { failedLog: at(REPORT, "Every shard reported", "HTTP 503") }, false, REPORT],
    ["a 5xx another job logged does not clear the job that failed", [report(COLLECT), tests("failure")], { failedLog: [at(REPORT, COLLECT, EGRESS), at("Typecheck and tests", "Test", "✖ breaks")].join("\n") }, false, REPORT],
  ];
  for (const [what, jobs, said, infrastructure, failedStep] of OUTSIDE) {
    test(what, () => {
      const { v } = read(jobs, said);
      assert.deepEqual([v.pass, !!v.infrastructure, v.failedStep], [false, infrastructure, failedStep], v.reason);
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

test("a run still going counts its finished jobs and names the first red one", () => {
  const p = ciProgress([
    job("lint", "failure", 3, { status: "completed" }),
    job("unit", "success", 3, { status: "completed" }),
    job("e2e", null, 2, { status: "in_progress" }),
    job("build", null, 0, { status: "queued" }),
  ]);
  assert.deepEqual(p, { done: 2, total: 4, running: "e2e", failed: "lint" });
});

describe("readLandingState, from rollups recorded off live pull requests", () => {
  type Fixture = { view: Record<string, unknown> & { statusCheckRollup: Record<string, string>[] }; run?: object; jobs?: object[] };
  const fixture = (name: string): Fixture =>
    JSON.parse(readFileSync(path.join(import.meta.dirname, "fixtures", `rollup-${name}.json`), "utf8"));
  const LOG = "Typecheck and tests\tTest\t2026-10-12T19:07:30Z test at tools/loop/tests/x.test.ts:9:5\n✖ breaks (2.1ms)";
  const read = (f: Fixture, over: Record<string, unknown> = {}) => {
    const asked: string[][] = [];
    const gh = (args: string[]) => {
      asked.push(args);
      const landing = landingAnswer(args, { ...f.view, ...over } as never);
      if (landing !== null) return landing;
      if (args[0] === "run" && args[1] === "view" && args.includes("--log-failed")) return LOG;
      if (ciCall(args)?.kind === "jobs") return JSON.stringify(restJobs(f.jobs as never));
      if (ciCall(args)?.kind === "run") return JSON.stringify(restRun(f.run as never));
      throw new Error(`unexpected gh ${args.join(" ")}`);
    };
    return { state: readLandingState("metasito/murlan", 7, gh, Date.now() + 60_000), asked };
  };

  test("a SUCCESS gate passes, naming its run, over REST: the pull request, then its head's checks and statuses", () => {
    const green = fixture("green");
    const { state, asked } = read(green);
    assert.deepEqual(asked.map((a) => ciCall(a)?.kind), ["pull", "check-runs", "status"]);
    assert.ok(asked.every((a) => a[0] === "api"), "no gh pr view: GraphQL is refused in a cloud session");
    assert.ok(asked[1].includes("--paginate"), "every page of the head's check runs");
    assert.match(String(asked[1].at(-1)), new RegExp(`commits/${green.view.headRefOid}/check-runs`));
    assert.equal(state.pr.headRefOid, green.view.headRefOid);
    assert.equal(state.pr.mergeStateStatus, "CLEAN");
    assert.equal(state.pr.armed, false);
    assert.deepEqual([state.ci.pass, state.ci.runId, state.ci.head], [true, 38298348044, green.view.headRefOid]);
  });

  test("a gate not yet reported, with the run's other jobs going, waits and says how far it got", () => {
    const { state } = read(fixture("absent"));
    assert.equal(state.ci.pass, false);
    assert.equal(state.ci.waiting, true);
    assert.match(state.ci.reason, /CI gate has not reported/);
    assert.deepEqual(state.progress, { done: 7, total: 28, running: "Typecheck and tests", failed: null });
  });

  test("a gate that has reported and not completed waits, with progress from the other entries", () => {
    const { state } = read(fixture("pending"));
    assert.equal(state.ci.waiting, true);
    assert.match(state.ci.reason, /CI gate is (queued|in_progress)/);
    assert.equal(state.progress.total, fixture("pending").view.statusCheckRollup.length - 1);
  });

  test("a head no check has reported on yet is a run still appearing, on its own budget", () => {
    const { state } = read(fixture("absent"), { statusCheckRollup: [] });
    assert.equal(state.ci.pass, false);
    assert.equal(state.ci.appearing, true);
    assert.equal(state.ci.infrastructure, true);
  });

  test("a red gate reaches decideVerdict with that run's own jobs and log", () => {
    const { state, asked } = read(fixture("red"));
    assert.equal(state.ci.pass, false);
    assert.notEqual(state.ci.infrastructure, true);
    assert.equal(state.ci.runId, 38295085768);
    assert.equal(state.ci.failedStep, "Typecheck and tests");
    assert.deepEqual(state.ci.testIds, ["tools/loop/tests/x.test.ts › breaks"]);
    const landing = ["pull", "check-runs", "status"];
    const jobIds = (fixture("red").jobs as { id?: number; databaseId?: number }[]).map((j) => j.id ?? j.databaseId);
    const ofItsJobs = (a: string[]) => jobIds.some((id) => a[1] === `repos/metasito/murlan/check-runs/${id}/annotations`);
    assert.ok(asked.every((a) => landing.includes(String(ciCall(a)?.kind)) || a.some((x) => x.includes("38295085768")) || ofItsJobs(a)), JSON.stringify(asked));
  });

  test("a red gate carries its run's attempt, so a rerun from outside the loop is a new reading", () => {
    const red = fixture("red");
    const { state, asked } = read({ ...red, run: { ...red.run, attempt: 2 } });
    assert.equal(state.ci.attempt, 2);
    assert.ok(asked.some((a) => ciCall(a)?.kind === "run"), "the run itself is read, for its run_attempt");
  });

  // A workflow_dispatch run of ci.yml on the same head reports a second `CI gate` beside the first.
  test("with two CI gate entries on one head, the later one is the verdict, in whichever order they are listed", () => {
    const green = fixture("green");
    const gateOf = (f: Fixture) => f.view.statusCheckRollup.find((e) => e.name === "CI gate")!;
    const older = { ...gateOf(fixture("red")), startedAt: "2026-10-12T18:00:00Z", completedAt: "2026-10-12T18:20:00Z" };
    const newer = { ...gateOf(green), startedAt: "2026-10-12T19:00:00Z", completedAt: "2026-10-12T19:20:00Z" };
    const others = green.view.statusCheckRollup.filter((e) => e.name !== "CI gate");
    for (const rollup of [[older, newer], [newer, older]]) {
      const { state } = read(green, { statusCheckRollup: [...others, ...rollup] });
      assert.equal(state.ci.pass, true, JSON.stringify(rollup));
    }
    const running = { ...newer, status: "IN_PROGRESS", conclusion: "", completedAt: "0001-01-01T00:00:00Z" };
    assert.equal(read(green, { statusCheckRollup: [...others, older, running] }).state.ci.waiting, true);
  });

  test("autoMergeRequest set is armed", () => {
    const { state } = read(fixture("red"), { autoMergeRequest: { mergeMethod: "MERGE", enabledAt: "2026-10-12T19:05:00Z" } });
    assert.equal(state.pr.armed, true);
  });

  test("a pull request gh cannot read throws, for the caller to judge", () => {
    const gh = () => {
      throw new Error("error connecting to api.github.com");
    };
    assert.throws(() => readLandingState("metasito/murlan", 7, gh, Date.now() + 60_000), /error connecting/);
  });
});
