// publish-image.yml builds beside CI, so what keeps an untested commit off production is the order here:
// the build pushes no tag, and release.yml reads only tags.
import { test } from "node:test";
import assert from "node:assert/strict";
import { loadWorkflow, step, stepIndex } from "../helpers/workflow.ts";

const job = loadWorkflow("publish-image.yml").jobs.publish;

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
  assert.equal(tagging[0].if, undefined, "a condition of its own would run it past a failed wait");
  assert.ok(stepIndex(job, "Tag the image with its commit") > stepIndex(job, "Wait for CI to pass this commit"));
});

test("a workflow_run publishes only a CI run that passed", () => {
  for (const needed of ["conclusion == 'success'", "event == 'push'"]) assert.ok(String(job.if).includes(needed), needed);
});

test("a failed side-by-side run still reds the publish", () => {
  assert.equal(step(job, "The side-by-side run passed").if, "steps.overlap.outcome == 'failure'");
});
