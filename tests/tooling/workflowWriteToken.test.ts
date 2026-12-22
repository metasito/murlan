// A pull request's run executes the head's own code, and a token is scoped to the job, not the step:
// a job such a run can start must not hold one that writes the repository.
import { test } from "node:test";
import assert from "node:assert/strict";
import { CI_COMMIT_IF, CI_INSTALL_IF, committersIn, FOLLOWS_SCHEDULE, gateProblems, keepsReport, MEASURED } from "../helpers/timingsCommit.ts";
import { loadWorkflow, workflowFiles, type Job, type Step, type Workflow } from "../helpers/workflow.ts";

const PR_TRIGGERS = ["pull_request", "pull_request_target", "pull_request_review", "pull_request_review_comment", "issue_comment"];

const triggers = (on: unknown): string[] =>
  typeof on === "string" ? [on] : Array.isArray(on) ? on.map(String) : Object.keys((on ?? {}) as object);

/** The jobs of `workflow` that hold a `contents: write` token, or whatever token the repository gives a job that names none. */
function writers(workflow: Workflow): string[] {
  const writes = (permissions: unknown) =>
    permissions === undefined || permissions === "write-all" || (permissions as Record<string, string> | undefined)?.contents === "write";
  return Object.entries(workflow.jobs)
    .filter(([, job]) => writes(job.permissions ?? workflow.permissions))
    .map(([id]) => id);
}

/** The writing jobs a pull request can start, directly or by finishing a run `workflow_run` follows. */
function exposed(workflow: Workflow): string[] {
  const on = triggers(workflow.on);
  if (on.some((t) => PR_TRIGGERS.includes(t))) return writers(workflow);
  if (!on.includes("workflow_run")) return [];
  return writers(workflow).filter((id) => String(workflow.jobs[id].if) !== FOLLOWS_SCHEDULE);
}

/**
 * Whether ci.yml's browser-report still needs its token: it commits the weekly timings itself, pushes nothing
 * else, and no pull request's run reaches the push. A token outliving any of that is exposed like any other.
 */
function stillCommitsTimings(file: string, workflow: Workflow, id: string): boolean {
  if (file !== "ci.yml" || id !== "browser-report" || keepsReport(workflow)) return false;
  const [commit, ...more] = committersIn(file, workflow).filter((c) => c.id === id);
  const pushes = (workflow.jobs[id].steps ?? []).filter((s) => /\bgit push\b/.test(s.run ?? ""));
  return commit !== undefined && more.length === 0 && pushes.length === 1 && pushes[0] === commit.step && gateProblems(commit).length === 0;
}

const offenders = (file: string, workflow: Workflow) =>
  exposed(workflow).filter((id) => !stillCommitsTimings(file, workflow, id)).map((id) => `${file}:${id}`);

test("no job a pull request can start holds a token that writes the repository", () => {
  const files = workflowFiles();
  assert.ok(files.length >= 6, `found ${files.length} workflows`);
  const all = files.map((file) => ({ file, workflow: loadWorkflow(file) }));
  assert.ok(all.filter(({ workflow }) => triggers(workflow.on).includes("pull_request")).length >= 1, "no workflow runs on a pull request");
  // The timings commit pushes to main: a scan that finds no writer at all is not reading permissions.
  assert.ok(all.some(({ workflow }) => writers(workflow).length > 0), "found no job with contents: write");
  assert.deepEqual(all.flatMap(({ file, workflow }) => offenders(file, workflow)), []);
});

test("the scan reads every shape a trigger and a permission take", () => {
  const job = (permissions?: unknown, condition?: string) => ({ permissions, if: condition }) as never;
  const write = { contents: "write" };
  assert.deepEqual(exposed({ on: { pull_request: null }, jobs: { a: job(write), b: job({ contents: "read" }) } }), ["a"]);
  assert.deepEqual(exposed({ on: ["push", "pull_request_target"], permissions: write, jobs: { a: job(), b: job({}) } }), ["a"]);
  assert.deepEqual(exposed({ on: "pull_request", jobs: { a: job("write-all") } }), ["a"]);
  assert.deepEqual(exposed({ on: { workflow_run: {} }, jobs: { a: job(write), b: job(write, FOLLOWS_SCHEDULE) } }), ["a"]);
  assert.deepEqual(exposed({ on: "pull_request", jobs: { a: job() } }), ["a"]);
  assert.deepEqual(exposed({ on: { schedule: [] }, jobs: { a: job(write) } }), []);
});

test("browser-report's token is excused only while it commits the timings, and no other job's ever is", () => {
  const install: Step = { id: "install", uses: "./.github/actions/install", if: CI_INSTALL_IF };
  const commit: Step = { if: CI_COMMIT_IF, run: "git commit -q -m x -- tests/e2e/timings.json\ngit push" };
  const job = (steps: Step[], over: Partial<Job> = {}): Job => ({ permissions: { contents: "write" }, env: { COMMIT_TIMINGS: MEASURED }, steps, ...over });
  const found = (j: Job, id = "browser-report", file = "ci.yml") => offenders(file, { on: { pull_request: null }, permissions: {}, jobs: { [id]: j } });

  assert.deepEqual(found(job([install, commit])), []);
  const red = ["ci.yml:browser-report"];
  assert.deepEqual(found(job([install])), red, "the commit is gone");
  assert.deepEqual(found(job([install, { ...commit, run: "git commit -q -m x -- tests/e2e/timings.json" }])), red, "it no longer pushes");
  assert.deepEqual(found(job([install, commit, { run: "git push origin x" }])), red, "it pushes something else too");
  assert.deepEqual(found(job([install, commit, { uses: "actions/upload-artifact@v7", with: { name: "weekly-e2e-report" } }])), red, "e2e-timings.yml commits instead");
  assert.deepEqual(found(job([install, { ...commit, if: undefined }])), red, "a pull request's run reaches the push");
  assert.deepEqual(found(job([install, commit], { env: { COMMIT_TIMINGS: "true" } })), red, "every run commits");
  assert.deepEqual(found(job([install, commit]), "build"), ["ci.yml:build"]);
  assert.deepEqual(found(job([install, commit]), "browser-report", "other.yml"), ["other.yml:browser-report"]);
});
