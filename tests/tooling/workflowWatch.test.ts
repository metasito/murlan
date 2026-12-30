import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { loadWorkflow, stepIn, workflowFiles } from "../helpers/workflow.ts";
import { ciCall, fieldOf, restJobs, restRuns } from "../../tools/loop/tests/helpers/restCi.ts";
import { STUCK, titleOf, watchWorkflows, watched, WORKFLOW_RED_LABEL } from "../../tools/ci/watch-workflows.ts";

const repoRoot = path.resolve(import.meta.dirname, "..", "..");
const REPO = "metasito/murlan";

type Row = { id: number; conclusion: string | null; event?: string; branch?: string; status?: string; jobs?: { name: string; conclusion: string | null; steps?: number }[] };
type Issue = { number: number; title: string; body: string; label: string; state: string; user?: string };
const url = (id: number) => `https://github.com/${REPO}/actions/runs/${id}`;
const passed = [{ name: "work", conclusion: "success", steps: 3 }];
const failed = [{ name: "work", conclusion: "failure", steps: 3 }];
const skipped = [{ name: "work", conclusion: "skipped", steps: 0 }];

/** A GitHub that keeps what is written to it, so a second watch reads the first one's issues. */
function hub(runs: Record<string, Row[]>, { states = {}, issues = [], comments = [] }: { states?: Record<string, string>; issues?: Issue[]; comments?: { body: string; user: string }[] } = {}) {
  const writes: string[] = [];
  const said = [...comments];
  const gh = (args: string[]): string => {
    const ci = ciCall(args);
    if (ci?.kind === "workflows") return JSON.stringify([{ workflows: Object.keys(runs).map((f) => ({ path: `.github/workflows/${f}`, state: states[f] ?? "active" })) }]);
    if (ci?.kind === "workflow-runs" || ci?.kind === "runs") {
      const want = (key: string, value?: string) => !ci.query.get(key) || ci.query.get(key) === value;
      const rows = (runs[ci.workflow!] ?? []).filter((r) => want("event", r.event ?? "schedule") && want("branch", r.branch ?? "main") && want("status", r.status ?? "completed"));
      return JSON.stringify(restRuns(rows.map((r) => ({ databaseId: r.id, status: r.status ?? "completed", conclusion: r.conclusion, event: r.event ?? "schedule", branch: r.branch ?? "main", url: url(r.id), createdAt: "2026-12-01T00:00:00Z" }))));
    }
    if (ci?.kind === "jobs") return JSON.stringify(restJobs(Object.values(runs).flat().find((r) => r.id === ci.id)?.jobs ?? []));
    if (ci?.kind === "annotations") return "[]";
    if (ci?.kind === "issues") {
      const label = ci.query.get("labels");
      const rows = issues.filter((i) => (!label || i.label === label) && (ci.query.get("state") === "all" || i.state === "open"));
      return JSON.stringify([rows.map((i) => ({ ...i, user: { login: i.user ?? "github-actions[bot]" } }))]);
    }
    if (ci?.kind === "all-comments") return JSON.stringify([said.map((c) => ({ body: c.body, user: { login: c.user } }))]);
    if (ci?.kind === "create") {
      issues.push({ number: 100 + issues.length, title: fieldOf(args, "title")!, body: fieldOf(args, "body")!, label: fieldOf(args, "labels[]")!, state: "open" });
      writes.push(`file ${fieldOf(args, "title")}`);
      return JSON.stringify({ html_url: "filed" });
    }
    if (ci?.kind === "comment") {
      said.push({ body: fieldOf(args, "body")!, user: "github-actions[bot]" });
      writes.push(`comment ${ci.id}`);
      return "{}";
    }
    if (ci?.kind === "edit-issue") {
      if (fieldOf(args, "state") === "closed") issues.find((i) => i.number === ci.id)!.state = "closed";
      writes.push(`close ${ci.id}`);
      return "{}";
    }
    throw new Error(`unexpected gh call: ${args.join(" ")}`);
  };
  return { gh, writes, issues, runs };
}

/** A tree of its own: `nightly.yml` on a schedule, `guard.yml` on pull requests, and `ci.yml` left out. */
function tree(files: Record<string, string> = { "nightly.yml": "on:\n  schedule:\n    - cron: '1 1 * * *'\n", "guard.yml": "on: pull_request_target\n" }) {
  const dir = mkdtempSync(path.join(tmpdir(), "watch-"));
  for (const [name, text] of Object.entries(files)) writeFileSync(path.join(dir, name), text);
  return dir;
}
const watch = (h: ReturnType<typeof hub>, dir = tree()) => watchWorkflows({ gh: h.gh, repo: REPO, dir });

describe("a scheduled workflow red on main", () => {
  test("is filed once, commented on by each later red run, and closed by a green one", () => {
    const h = hub({ "nightly.yml": [{ id: 11, conclusion: "failure", jobs: failed }], "guard.yml": [] });
    watch(h);
    assert.deepEqual(h.writes, [`file ${titleOf("nightly.yml")}`]);
    assert.equal(h.issues[0].label, WORKFLOW_RED_LABEL);
    assert.match(h.issues[0].body, /`work` failed[\s\S]*runs\/11\)/);

    watch(h);
    assert.equal(h.writes.length, 1, "the same run was told twice");

    h.runs["nightly.yml"].unshift({ id: 12, conclusion: "failure", jobs: failed });
    watch(h);
    watch(h);
    assert.deepEqual(h.writes.slice(1), ["comment 100"], "one ongoing red is one issue");

    h.runs["nightly.yml"].unshift({ id: 13, conclusion: "success", jobs: passed });
    watch(h);
    assert.deepEqual(h.writes.slice(2), ["comment 100", "close 100"]);
    watch(h);
    assert.equal(h.writes.length, 4);
  });

  test("that its own reporter already filed is not told again, though an outsider naming the run counts for nothing", () => {
    const red = { "nightly.yml": [{ id: 11, conclusion: "failure", jobs: failed }] };
    const own = hub(red, { comments: [{ user: "github-actions[bot]", body: `The soak failed. [Run](${url(11)})` }] });
    assert.match(watch(own).lines.join(), /already told/);
    assert.deepEqual(own.writes, []);
    const outsider = hub(red, { comments: [{ user: "someone", body: url(11) }] });
    watch(outsider);
    assert.equal(outsider.writes.length, 1);
  });

  test("a run whose jobs were all skipped neither closes nor hides the red under it", () => {
    const h = hub(
      { "nightly.yml": [{ id: 12, conclusion: "success", jobs: skipped }, { id: 11, conclusion: "failure", jobs: failed }] },
      { issues: [{ number: 7, title: titleOf("nightly.yml"), body: url(9), label: WORKFLOW_RED_LABEL, state: "open" }] },
    );
    watch(h);
    assert.deepEqual(h.writes, ["comment 7"]);
  });

  test("one cancelled run is passed over; a row of them is news", () => {
    const cancelled = (id: number): Row => ({ id, conclusion: "cancelled", jobs: [{ name: "work", conclusion: "cancelled", steps: 2 }] });
    const once = hub({ "nightly.yml": [cancelled(12), { id: 11, conclusion: "success", jobs: passed }] });
    watch(once);
    assert.deepEqual(once.writes, []);
    const row = hub({ "nightly.yml": Array.from({ length: STUCK }, (_, i) => cancelled(20 - i)) });
    watch(row);
    assert.match(row.issues[0]?.body ?? "", /measured nothing/);
  });

  test("a schedule GitHub turned off for inactivity is red; one the owner turned off is not, and its issue closes", () => {
    const rows = { "nightly.yml": [{ id: 11, conclusion: "success", jobs: passed }], "other.yml": [] };
    const dir = tree({ "nightly.yml": "on: { schedule: [{ cron: '1 1 * * *' }] }\n", "other.yml": "on: { schedule: [{ cron: '1 1 * * *' }] }\n" });
    const lapsed = hub(rows, { states: { "nightly.yml": "disabled_inactivity" } });
    watch(lapsed, dir);
    assert.deepEqual(lapsed.writes, [`file ${titleOf("nightly.yml")}`]);
    const off = hub(rows, {
      states: { "nightly.yml": "disabled_manually" },
      issues: [{ number: 7, title: titleOf("nightly.yml"), body: "", label: WORKFLOW_RED_LABEL, state: "open" }],
    });
    watch(off, dir);
    assert.deepEqual(off.writes, ["comment 7", "close 7"]);
  });
});

describe("a workflow GitHub no longer starts (#2250)", () => {
  const never = (n: number, over: Partial<Row> = {}): Row[] => Array.from({ length: n }, (_, i) => ({ id: 50 - i, conclusion: "startup_failure", event: "pull_request_target", branch: "claude/x", ...over }));
  const nightly = [{ id: 11, conclusion: "success", jobs: passed }];

  test("is filed once, and closed by the first run that starts, red or green", () => {
    const h = hub({ "nightly.yml": nightly, "guard.yml": never(STUCK) });
    watch(h);
    assert.deepEqual(h.writes, [`file ${titleOf("guard.yml")}`]);
    assert.match(h.issues[0].body, /startup_failure/);
    h.runs["guard.yml"].unshift({ id: 60, conclusion: "startup_failure", event: "pull_request_target", branch: "claude/y" });
    watch(h);
    assert.equal(h.writes.length, 1, "each pull request repeats it: a comment a run would bury the issue");
    h.runs["guard.yml"].unshift({ id: 61, conclusion: "failure", event: "pull_request_target", branch: "claude/y", jobs: failed });
    watch(h);
    assert.deepEqual(h.writes.slice(1), ["comment 100", "close 100"]);
  });

  test("is not a branch that broke its own copy, nor fewer than a row of runs", () => {
    for (const rows of [never(STUCK, { event: "pull_request" }), never(STUCK, { event: "workflow_dispatch" }), never(STUCK - 1)]) {
      const h = hub({ "nightly.yml": nightly, "guard.yml": rows });
      watch(h);
      assert.deepEqual(h.writes, []);
    }
  });
});

describe("the watcher cannot pass by not looking", () => {
  test("every workflow in the tree with a schedule is watched, a new one included", () => {
    const text = (file: string) => readFileSync(path.join(repoRoot, ".github", "workflows", file), "utf8");
    const scheduled = workflowFiles().filter((f) => /^\s+- cron:/m.test(text(f)));
    assert.ok(scheduled.length >= 12, `only ${scheduled.length} scheduled workflows found`);
    assert.deepEqual(watched().filter((w) => w.scheduled).map((w) => w.file), scheduled.sort());

    const dir = mkdtempSync(path.join(tmpdir(), "watch-tree-"));
    cpSync(path.join(repoRoot, ".github", "workflows"), dir, { recursive: true });
    writeFileSync(path.join(dir, "planted.yml"), "name: Planted\non:\n  schedule:\n    - cron: '3 3 * * *'\njobs: {}\n");
    const h = hub({ "soak.yml": [], "planted.yml": [{ id: 11, conclusion: "failure", jobs: failed }] });
    watch(h, dir);
    rmSync(dir, { recursive: true });
    assert.deepEqual(h.writes, [`file ${titleOf("planted.yml")}`]);
  });

  test("ci.yml's red is main-red's, not filed a second time", () => {
    const h = hub({ "nightly.yml": [], "ci.yml": [{ id: 11, conclusion: "failure", jobs: failed }] });
    watch(h, tree({ "nightly.yml": "on: { schedule: [{ cron: '1 1 * * *' }] }\n", "ci.yml": "on: { schedule: [{ cron: '1 1 * * *' }] }\n" }));
    assert.deepEqual(h.writes, ["file main went red: ci.yml run 11"]);
  });

  test("what was filed while nobody could tell of ci.yml closes once main-red's answer is back, green or red", () => {
    const dir = tree({ "ci.yml": "on: { schedule: [{ cron: '1 1 * * *' }] }\n" });
    const lost = [{ name: "work", conclusion: "cancelled", steps: 2 }];
    for (const [conclusion, jobs] of [["success", passed], ["failure", failed]] as const) {
      const h = hub({ "ci.yml": Array.from({ length: STUCK }, (_, i): Row => ({ id: 20 - i, conclusion: "cancelled", jobs: lost })) });
      watch(h, dir);
      assert.deepEqual(h.writes, [`file ${titleOf("ci.yml")}`]);
      h.runs["ci.yml"].unshift({ id: 30, conclusion, jobs });
      watch(h, dir);
      watch(h, dir);
      assert.equal(h.issues.find((i) => i.title === titleOf("ci.yml"))?.state, "closed", conclusion);
      assert.equal(h.writes.filter((w) => w === "close 100").length, 1);
    }
  });

  test("no scheduled workflow, in the tree or on GitHub, is an error", () => {
    assert.throws(() => watch(hub({ "guard.yml": [] }), tree({ "guard.yml": "on: push\n" })), /looking in the wrong place/);
    assert.throws(() => watch(hub({ "guard.yml": [] })), /none of the tree's scheduled workflows/);
  });

  test("a workflow that cannot be read is an error, and the others are still settled", () => {
    const h = hub({ "guard.yml": never2(), "nightly.yml": [] });
    const gh = (args: string[]) => {
      if (ciCall(args)?.workflow === "nightly.yml") throw new Error("HTTP 502\nmore");
      return h.gh(args);
    };
    const { errors } = watchWorkflows({ gh, repo: REPO, dir: tree() });
    assert.deepEqual(errors, ["nightly.yml: HTTP 502"]);
    assert.equal(h.writes.length, 1);
  });
  const never2 = (): Row[] => Array.from({ length: STUCK }, (_, i) => ({ id: 50 - i, conclusion: "startup_failure", event: "pull_request_target" }));

  test("workflow-watch.yml runs it on a schedule, and reports its own failure on the issue it would itself close", () => {
    const workflow = loadWorkflow("workflow-watch.yml");
    const { job, step: run } = stepIn(workflow, "File the red workflows");
    assert.match(run.run ?? "", /tools\/ci\/watch-workflows\.ts$/);
    assert.equal(run.if, undefined);
    assert.equal(run["continue-on-error"], undefined);
    assert.deepEqual(workflow.permissions, { contents: "read", actions: "read", checks: "read", issues: "write" });
    const report = job.steps?.at(-1);
    assert.equal(report?.if, "failure()");
    assert.ok(report?.run?.includes(`report-to-tracker.sh "${titleOf("workflow-watch.yml")}" watch-failure.md ${WORKFLOW_RED_LABEL} `));
  });
});

test("a push that turns main's CI red is filed when it ends, not at the next schedule", () => {
  const workflow = loadWorkflow("workflow-watch.yml");
  assert.deepEqual((workflow.on as Record<string, unknown>).workflow_run, { workflows: [loadWorkflow("ci.yml").name], types: ["completed"], branches: ["main"] });
  const { job } = stepIn(workflow, "File the red workflows");
  assert.equal(job.if, "github.event_name != 'workflow_run' || (github.event.workflow_run.event != 'pull_request' && github.event.workflow_run.conclusion == 'failure')");
});

test("main is read by the browser job's name, which mainHealth.ts matches", () => {
  assert.match(String(loadWorkflow("ci.yml").jobs.browser?.name), /^Browser tests/);
});
