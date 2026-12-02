import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadWorkflow, workflowFiles } from "../helpers/workflow.ts";

const rulesPath = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "docs", "agents", "RULES.md");

/** Every job in every workflow, with its own `timeout-minutes`, if it declares one. */
function jobs(): { job: string; minutes: unknown }[] {
  return workflowFiles().flatMap((file) =>
    Object.entries(loadWorkflow(file).jobs).map(([id, job]) => ({ job: `${file}:${id}`, minutes: job["timeout-minutes"] })),
  );
}

test("every CI job caps its own run time", () => {
  const all = jobs();
  assert.ok(all.length >= 15, `found only ${all.length} jobs; the parser no longer sees the workflows`);
  assert.deepEqual(all.filter((j) => j.minutes === undefined).map((j) => j.job), [], "a hung job without a cap runs for GitHub's 6-hour default");
});

test("each device compile is capped at the budget rule 46 gives it", () => {
  const rules = readFileSync(rulesPath, "utf8");
  const rule = /^46\. [^\n]*`Android compiles` `timeout-minutes: (\d+)`[^\n]*`iOS compiles` `timeout-minutes: (\d+)`/m.exec(rules);
  assert.ok(rule, "rule 46 no longer names each device compile's budget as `timeout-minutes: N`");
  const caps = jobs().filter((j) => j.job === "ci.yml:android-build" || j.job === "ci.yml:ios-build");
  assert.deepEqual(
    caps.map((j) => [j.job, j.minutes]),
    [
      ["ci.yml:android-build", Number(rule[1])],
      ["ci.yml:ios-build", Number(rule[2])],
    ],
  );
});

test("every step that runs apt-get caps its own run time", () => {
  const uncapped = workflowFiles().flatMap((file) =>
    Object.entries(loadWorkflow(file).jobs).flatMap(([id, job]) =>
      (job.steps ?? [])
        .filter((step: { run?: string; "timeout-minutes"?: unknown }) => /\bapt-get\b/.test(step.run ?? "") && step["timeout-minutes"] === undefined)
        .map((step: { name?: string }) => `${file}:${id}:${step.name}`),
    ),
  );
  assert.deepEqual(uncapped, [], "a stuck apt mirror would hold the step for the whole job's timeout");
});
