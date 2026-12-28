import { test } from "node:test";
import assert from "node:assert/strict";

import { clampTimings } from "../../tools/ci/clamp-timings.mjs";
import { RATIO } from "../../tools/ci/e2e-budget.mjs";
import { timingsMeasurers } from "../helpers/timingsCommit.ts";
import { allSteps, loadWorkflow, workflowFiles } from "../helpers/workflow.ts";

test("a spec measured past RATIO times its committed time keeps the committed time, and is named", () => {
  const { timings, kept } = clampTimings({ "tableProportions.spec.ts": 90, "cardScale.spec.ts": 10 }, { "tableProportions.spec.ts": 22.8, "cardScale.spec.ts": 5.8 });
  assert.deepEqual(timings, { "tableProportions.spec.ts": 22.8, "cardScale.spec.ts": 10 });
  assert.deepEqual(kept, [{ file: "tableProportions.spec.ts", measured: 90, committed: 22.8 }]);
  assert.equal(clampTimings({ "a.spec.ts": 20 * RATIO }, { "a.spec.ts": 20 }).timings["a.spec.ts"], 20 * RATIO);
});

test("a faster spec and a spec with no committed time take the measurement", () => {
  const { timings, kept } = clampTimings({ "tableProportions.spec.ts": 10, "brandNew.spec.ts": 300 }, { "tableProportions.spec.ts": 22.8 });
  assert.deepEqual(timings, { "tableProportions.spec.ts": 10, "brandNew.spec.ts": 300 });
  assert.deepEqual(kept, []);
});

test("the weekly run clamps what it measured before it judges it", () => {
  for (const { file, step } of timingsMeasurers()) {
    const commands = (step.run ?? "").match(/e2e-timings\.mjs|clamp-timings\.mjs|e2e-shard\.mjs judge/g);
    assert.deepEqual(commands, ["e2e-timings.mjs", "clamp-timings.mjs", "e2e-shard.mjs judge"], file);
  }
});

test("only the weekly run clamps: the e2e-timings artefact keeps the measurements", () => {
  const clamping = workflowFiles().flatMap((file) => allSteps(loadWorkflow(file)).flatMap((s) => (s.run?.match(/clamp-timings\.mjs/g) ?? []).map(() => `${file}: ${s.name}`)));
  assert.deepEqual(clamping, timingsMeasurers().map(({ file, step }) => `${file}: ${step.name}`));
});
