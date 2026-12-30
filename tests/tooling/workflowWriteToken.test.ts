// A pull request's run executes the head's own code, and a token is scoped to the job, not the step:
// a job such a run can start must not hold one that writes the repository.
import { test } from "node:test";
import assert from "node:assert/strict";
import { loadWorkflow, workflowFiles, type Workflow } from "../helpers/workflow.ts";

/** The one condition that keeps a pull request's run from starting a `workflow_run` job. */
const FOLLOWS_SCHEDULE = "github.event.workflow_run.event == 'schedule'";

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

test("no job a pull request can start holds a token that writes the repository", () => {
  const files = workflowFiles();
  assert.ok(files.length >= 6, `found ${files.length} workflows`);
  const all = files.map((file) => ({ file, workflow: loadWorkflow(file) }));
  assert.ok(all.filter(({ workflow }) => triggers(workflow.on).includes("pull_request")).length >= 1, "no workflow runs on a pull request");
  // main takes no direct push, so no workflow has a use for one; the shapes below prove the scan reads permissions.
  assert.deepEqual(all.flatMap(({ file, workflow }) => writers(workflow).map((id) => `${file}:${id}`)), []);
  assert.deepEqual(all.flatMap(({ file, workflow }) => exposed(workflow).map((id) => `${file}:${id}`)), []);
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
