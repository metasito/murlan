// A push skips the suite on a marked tree, so what may mark one, and whose mark counts, is checked here.
import { test } from "node:test";
import assert from "node:assert/strict";
import { MARK, passedInFull } from "../../tools/ci/full-green.mjs";
import { output } from "../../tools/ci/scope.mjs";
import { JOBS } from "../../tools/ci/scopeOf.mjs";
import { loadWorkflow, step, stepIndex } from "../helpers/workflow.ts";

const RUN = { path: ".github/workflows/ci.yml", conclusion: "success", html_url: "u" };
const api = (artifact: object, run: object = {}) => (route: string) =>
  route.includes("/artifacts?")
    ? { artifacts: [{ expired: false, workflow_run: { id: 1, repository_id: 7, head_repository_id: 7 }, ...artifact }] }
    : { ...RUN, ...run };

test("only an unexpired mark of this repository's green CI run counts", () => {
  assert.equal(passedInFull("t", "o/r", api({})), "u");
  assert.equal(passedInFull("t", "o/r", api({ expired: true })), null);
  assert.equal(passedInFull("t", "o/r", api({ workflow_run: { id: 1, repository_id: 7, head_repository_id: 8 } })), null);
  assert.equal(passedInFull("t", "o/r", api({}, { conclusion: "failure" })), null);
  assert.equal(passedInFull("t", "o/r", api({}, { conclusion: null })), null);
  assert.equal(passedInFull("t", "o/r", api({}, { path: ".github/workflows/other.yml" })), null);
});

test("the gate marks a tree only when every job ran and passed, on every spec", () => {
  const gate = loadWorkflow("ci.yml").jobs["ci-gate"];
  const marking = step(gate, "tree");
  for (const job of JOBS) assert.ok(String(marking.if).includes(`needs.${job}.result == 'success'`), job);
  assert.ok(String(marking.if).startsWith("success() &&"), "a red verdict must not mark");
  assert.ok(String(marking.if).includes("needs.scope.outputs.all-specs == 'true'"));
  assert.ok(stepIndex(gate, "tree") > stepIndex(gate, "Every test that ran passed, and none was skipped unheard"));
  assert.equal(step(gate, "Upload full-green").with?.name, `${MARK}\${{ steps.tree.outputs.tree }}`);
});

test("a marked tree runs no suite", () => {
  const jobs = JSON.parse(output(["--nothing"]).replace("jobs=", ""));
  assert.deepEqual(jobs, Object.fromEntries(JOBS.map((job) => [job, false])));
});
