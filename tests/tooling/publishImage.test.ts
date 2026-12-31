// publish-image.yml builds beside CI, so what keeps an untested commit off production is the order here:
// the build pushes no tag, and release.yml reads only tags.
import { test } from "node:test";
import assert from "node:assert/strict";
import { loadWorkflow, step, stepIndex } from "../helpers/workflow.ts";

const { publish: job, unpublished } = loadWorkflow("publish-image.yml").jobs;

test("the build pushes by digest alone", () => {
  const build = step(job, "build").with ?? {};
  assert.equal(build.tags, undefined);
  assert.match(String(build.outputs), /push-by-digest=true/);
});

test("no tag is written before CI passed the commit", () => {
  const wait = step(job, "Wait for CI to pass this commit");
  assert.equal(wait.if, "github.event_name == 'push'");
  assert.equal(wait["continue-on-error"], undefined);
  assert.match(String(wait.run), /await-run\.mjs/);
  const tagging = (job.steps ?? []).filter((s) => /imagetools create/.test(s.run ?? ""));
  assert.deepEqual(tagging.map((s) => s.name), ["Tag the image with its commit"]);
  // No status function, so a failed wait still stops it.
  assert.equal(tagging[0].if, "steps.ci.outputs.superseded != 'true'");
  assert.ok(stepIndex(job, "Tag the image with its commit") > stepIndex(job, "Wait for CI to pass this commit"));
});

test("a workflow_run publishes only a passed commit that still has no tag", () => {
  for (const needed of ["conclusion == 'success'", "event == 'push'"]) assert.ok(String(unpublished.if).includes(needed), needed);
  assert.ok(String(job.if).includes("needs.unpublished.outputs.missing == 'true'"));
});

test("a failed side-by-side run still reds the publish", () => {
  assert.equal(step(job, "The side-by-side run passed").if, "steps.deps.outcome == 'failure' || steps.overlap.outcome == 'failure'");
  for (const key of ["deps", "overlap"]) assert.ok(step(job, key)["timeout-minutes"], `${key} could take the job's whole limit`);
});
