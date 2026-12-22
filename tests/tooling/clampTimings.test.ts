import { test } from "node:test";
import assert from "node:assert/strict";

import { clampTimings } from "../../tools/ci/clamp-timings.mjs";
import { RATIO } from "../../tools/ci/e2e-budget.mjs";
import { timingsCommitters } from "../helpers/timingsCommit.ts";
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

test("the weekly commit clamps every measurement before it compares or commits it, a re-derived one too", () => {
  const COMMAND = /node tools\/ci\/(e2e-timings\.mjs \S*merged-report\.json|clamp-timings\.mjs|e2e-shard\.mjs judge)|git (?:diff|commit|push|fetch|reset)\b/g;
  const commands = (run: string) => (run.match(COMMAND) ?? []).map((c) => c.replace(/^node tools\/ci\/| \S*merged-report\.json"?$/g, ""));
  for (const { file, job, step } of timingsCommitters()) {
    const loop = /for attempt in [^\n]*; do\n([\s\S]*?)\n\s*done\n/.exec(step.run ?? "")?.[1] ?? "";
    const body = commands(loop);
    const again = body.indexOf("git reset") + 1;
    assert.ok(again > 0, `${file}: the commit no longer retries on a moved main`);
    // From the reset round to the next one, whichever end of the loop re-derives.
    assert.deepEqual([...body.slice(again), ...body.slice(0, again)], ["e2e-timings.mjs", "clamp-timings.mjs", "git diff", "e2e-shard.mjs judge", "git commit", "git push", "git fetch", "git reset"], file);
    const steps = job.steps ?? [];
    const first = commands(steps.slice(0, steps.indexOf(step) + 1).map((s) => s.run ?? "").join("\n"));
    assert.ok(first.includes("e2e-timings.mjs") && first.indexOf("e2e-timings.mjs") < first.indexOf("clamp-timings.mjs"), `${file}: the first attempt clamps before anything was measured`);
  }
});

test("only the weekly commit clamps: the e2e-timings artefact keeps the measurements", () => {
  const clamping = workflowFiles().flatMap((file) => allSteps(loadWorkflow(file)).flatMap((s) => (s.run?.match(/clamp-timings\.mjs/g) ?? []).map(() => `${file}: ${s.name}`)));
  assert.deepEqual(clamping, timingsCommitters().map(({ file, step }) => `${file}: ${step.name}`));
});
