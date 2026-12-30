import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadAction, loadWorkflow, workflowFiles, type Step } from "../helpers/workflow.ts";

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
  const caps = jobs().filter((j) => j.job === "native.yml:android-build" || j.job === "native.yml:ios-build");
  assert.deepEqual(
    caps.map((j) => [j.job, j.minutes]),
    [
      ["native.yml:android-build", Number(rule[1])],
      ["native.yml:ios-build", Number(rule[2])],
    ],
  );
});

const APT_CAP_MINUTES = 10;
const APT_USE = /(?:^|[\s;&|({])(?:apt-get|apt|aptitude)\s[^\n]*\b(?:install|update|upgrade)\b/;
const runsApt = (step: Step): boolean => (step.run ?? "").split("\n").some((line) => !line.trimStart().startsWith("#") && APT_USE.test(line));

test("every step that runs apt is capped at ten minutes, and none hides in a composite action", () => {
  const workflowSteps = workflowFiles().flatMap((file) =>
    Object.entries(loadWorkflow(file).jobs).flatMap(([id, job]) => (job.steps ?? []).map((step) => ({ where: `${file}:${id}:${step.name}`, step }))),
  );
  const actionsDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", ".github", "actions");
  const actionSteps = readdirSync(actionsDir).flatMap((name) => (loadAction(name).steps ?? []).map((step) => ({ where: `actions/${name}:${step.name}`, step })));
  const bad = [...workflowSteps, ...actionSteps].filter(({ where, step }) => {
    if (!runsApt(step)) return false;
    const cap = step["timeout-minutes"];
    return where.startsWith("actions/") || typeof cap !== "number" || cap > APT_CAP_MINUTES;
  });
  assert.deepEqual(bad.map((b) => b.where), [], "a stuck apt mirror holds a step for the job's whole timeout; a composite step cannot carry one");
});
