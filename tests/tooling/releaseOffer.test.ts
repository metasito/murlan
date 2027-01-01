// The nightly offer starts a release that only the owner's approval lets through (tools/release/offer.mjs).
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { asksApproval, notesOf, plan, titleOf, wasApproved } from "../../tools/release/offer.mjs";
import { loadWorkflow, step, stepIndex } from "../helpers/workflow.ts";

const root = path.resolve(import.meta.dirname, "..", "..");
const waiting = (databaseId: number, revision: string) => ({ databaseId, displayTitle: titleOf(revision) });

/** The real command, with `gh` answering each `gh api` path from `answers`. */
function ask(command: string, answers: Record<string, unknown>) {
  const dir = mkdtempSync(path.join(tmpdir(), "release-offer-"));
  try {
    const gh = path.join(dir, "gh.cjs");
    writeFileSync(gh, `const answers = ${JSON.stringify(answers)};
  const key = Object.keys(answers).find((k) => process.argv[3].includes(k));
if (!key) { console.error("unexpected gh " + process.argv.slice(2).join(" ")); process.exit(1); }
console.log(JSON.stringify(answers[key]));`);
    const { status, stderr } = spawnSync(process.execPath, ["tools/release/offer.mjs", command], {
      cwd: root,
      encoding: "utf8",
      env: { ...process.env, MURLAN_TEST_GH_SCRIPT: gh, GITHUB_RUN_ID: "7" },
    });
    return { passed: status === 0, stderr };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const approval = (state: string, name = "production") => [{ state, environments: [{ name }] }];

test("only a recorded approval of production lets an offer through", () => {
  assert.equal(wasApproved(approval("approved")), true);
  for (const reviews of [[], approval("rejected"), approval("approved", "preview"), {}, null]) assert.equal(wasApproved(reviews), false, JSON.stringify(reviews));
  assert.ok(ask("approved", { "runs/7/approvals": approval("approved") }).passed);
  assert.match(ask("approved", { "runs/7/approvals": [] }).stderr, /nobody approved/);
  assert.equal(ask("approved", {}).passed, false, "GitHub gave no answer");
});

test("nothing is offered while the environment asks nobody", () => {
  const rules = (...protection_rules: unknown[]) => ({ protection_rules });
  assert.equal(asksApproval(rules({ type: "required_reviewers", reviewers: [{}] })), true);
  for (const environment of [rules(), rules({ type: "required_reviewers", reviewers: [] }), rules({ type: "branch_policy" }), {}]) assert.equal(asksApproval(environment), false);
  assert.match(ask("offer", { "environments/production": rules() }).stderr, /no required reviewer/);
});

test("a release does not start beside a running one, and does beside one that waits", () => {
  const other = (status: string, name = "Release") => ({
    "status=in_progress": { workflow_runs: [{ id: 7 }, { id: 8, html_url: "https://x/8" }] },
    "runs/8/jobs": { jobs: [{ name, status }] },
  });
  assert.match(ask("alone", other("in_progress")).stderr, /another release is running.*\/8/);
  for (const state of [other("waiting"), other("in_progress", "Status")]) assert.ok(ask("alone", state).passed);
});

test("one offer waits, for main's newest image, and only when what is released changed", () => {
  const base = { live: "aaa", next: "bbb", files: ["shared/protocol.ts"], waiting: [] };
  assert.deepEqual(plan(base), { cancel: [], start: true });
  assert.deepEqual(plan({ ...base, files: ["Dockerfile"] }), { cancel: [], start: true });
  assert.deepEqual(plan({ ...base, files: ["docs/MAP.md", "tests/server/x.test.ts"] }), { cancel: [], start: false });
  assert.deepEqual(plan({ ...base, waiting: [waiting(1, "bbb")] }), { cancel: [], start: false }, "already offered");
  const mine = { databaseId: 3, displayTitle: "Release game (latest) of main" };
  assert.deepEqual(plan({ ...base, waiting: [waiting(1, "abc"), mine] }), { cancel: [1], start: true }, "a run a person started is left alone");
  assert.deepEqual(plan({ ...base, next: "aaa", files: [], waiting: [waiting(1, "abc")] }), { cancel: [1], start: false }, "released by hand since");
});

test("the list names pull requests by their titles", () => {
  assert.equal(
    notesOf("Merge pull request #12 from a/b\x00Faster deals\n\nmore\n\x01\nFix a typo\x00\x01\nMerge pull request #13 from a/c\x00\x01\n"),
    "- Faster deals (#12)\n- Fix a typo\n- Merge pull request #13 from a/c",
  );
  assert.match(notesOf("x\x00\x01".repeat(200)), /\n- and 50 more$/);
});

test("release.yml asks for the approval before it holds a key, and never goes back", () => {
  const workflow = loadWorkflow("release.yml") as ReturnType<typeof loadWorkflow> & { "run-name": string; concurrency: { group: string } };
  const { release } = workflow.jobs;
  assert.equal((release as { environment?: string }).environment, "production");
  const gate = step(release, "The owner approved this offer");
  assert.equal(gate.if, "inputs.offer != ''");
  assert.match(String(gate.run), /offer\.mjs approved$/);
  assert.equal(gate["continue-on-error"], undefined);
  const firstKey = (release.steps ?? []).findIndex((s) => s.uses?.startsWith("tailscale/"));
  assert.ok(firstKey > 0 && stepIndex(release, "The owner approved this offer") < firstKey);
  assert.ok(stepIndex(release, "No other release is running") < firstKey);
  const run = (release.steps ?? []).find((s) => s.run?.includes("release.mjs"));
  assert.match(String(run?.env?.FORWARD), /inputs\.offer && '--forward'/);
  assert.match(String(run?.run), /\$FORWARD/);
  // `plan` and `alone` find runs and jobs by these.
  assert.ok(workflow["run-name"].endsWith("${{ inputs.offer && ', offered' || '' }}"));
  assert.match(String(release.name), /inputs\.what == 'game' && 'Release'/);
  assert.match(workflow.concurrency.group, /^\$\{\{ inputs\.offer && format\('release-offer-\{0\}', github\.run_id\)/);
});
