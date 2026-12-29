import { after, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { git } from "../../tools/loop/cli.mjs";
import { compilesProven, outputs } from "../../tools/ci/scope.mjs";
import { COMPILES } from "../../tools/ci/scopeProven.mjs";
import { loadWorkflow } from "../helpers/workflow.ts";

type Run = { head: string; android?: string; ios?: string; pr?: number; at?: string };
type Tree = Record<string, string | null>;

const dirs: string[] = [];
after(() => dirs.forEach((d) => fs.rmSync(d, { recursive: true, force: true })));

/** A pull request whose first head, `proven`, adds a native module, on a base that then moves. */
function pullRequest() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "scope-proven-"));
  dirs.push(dir);
  const at = git(dir);
  const as = ["-c", "user.name=t", "-c", "user.email=t@example.com"];
  const commit = (files: Tree) => {
    for (const [f, text] of Object.entries(files)) {
      const file = path.join(dir, f);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      if (text === null) fs.rmSync(file);
      else fs.writeFileSync(file, text);
    }
    at(["add", "-A"]);
    at([...as, "commit", "-q", "-m", "c"]);
    return at.text(["rev-parse", "HEAD"]);
  };
  at(["init", "-q", "-b", "main"]);
  commit({ "app.json": "{}", "package.json": '{"dependencies":{"a":"1"}}', "package-lock.json": "1" });
  at(["switch", "-q", "-c", "pr"]);
  const proven = commit({ "modules/x/X.swift": "one\nlong enough to be found as a rename\n" });

  const onBase = (files: Tree) => {
    at(["switch", "-q", "main"]);
    commit(files);
    at(["switch", "-q", "pr"]);
  };
  const ask = (runs: Run[], { baseMoved = false, eventHead = "", eventName = "pull_request", hub }: { baseMoved?: boolean; eventHead?: string; eventName?: string; hub?: () => string } = {}) => {
    const sha = at.text(["rev-parse", "pr"]);
    at(["switch", "-q", "--detach", "main"]);
    at([...as, "merge", "-q", "--no-ff", "-m", "m", "pr"]);
    const event = path.join(dir, ".git", "event.json");
    fs.writeFileSync(event, JSON.stringify({ repository: { full_name: "o/r" }, pull_request: { number: 7, created_at: "2026-01-02T00:00:00Z", head: { sha: eventHead || sha, ref: "pr" } } }));
    const api = (args: string[]) => {
      if (args[1] === "graphql") return JSON.stringify({ data: { repository: { pullRequest: { timelineItems: { nodes: baseMoved ? [{}] : [] } } } } });
      const id = /runs\/(\d+)\/jobs/.exec(args[1]!)?.[1];
      if (!id) return JSON.stringify({ workflow_runs: runs.map((r, i) => ({ id: i, head_sha: r.head, created_at: r.at ?? "2026-01-03T00:00:00Z", pull_requests: [{ number: r.pr ?? 7 }] })) });
      const { android = "success", ios = "success" } = runs[Number(id)]!;
      return JSON.stringify({ jobs: [{ name: "Android compiles", conclusion: android }, { name: "iOS compiles", conclusion: ios }] });
    };
    return compilesProven({ GITHUB_EVENT_NAME: eventName, GITHUB_EVENT_PATH: event }, at, hub ?? api);
  };
  return { at, proven, commit, onBase, ask };
}

test("compiles proven on an earlier head are not repeated, past the runs that skipped them", () => {
  const { at, proven, commit, onBase, ask } = pullRequest();
  const next = commit({ "app.ts": "1" });
  commit({ "app.ts": "2" });
  onBase({ "server.ts": "1", "package.json": '{"dependencies":{"a":"1"},"scripts":{"x":"y"}}' });
  assert.equal(ask([{ head: next, android: "skipped", ios: "skipped" }, { head: proven }]), true);
  assert.equal(at.text(["rev-parse", "HEAD^2"]), at.text(["rev-parse", "pr"]));
});

test("a native input that changed since, on either side, compiles", () => {
  const cases: [string, "head" | "base", Tree[]][] = [
    ["the module edited", "head", [{ "modules/x/X.swift": "two" }]],
    ["the module moved out of modules/", "head", [{ "modules/x/X.swift": null, "elsewhere/X.swift": "one\nlong enough to be found as a rename\n" }]],
    ["the lockfile alone", "head", [{ "package-lock.json": "2" }]],
    ["the compile jobs' workflow", "head", [{ ".github/workflows/ci.yml": "x" }]],
    ["a dependency", "base", [{ "package.json": '{"dependencies":{"a":"2"}}' }]],
    ["config changed and put back, which the proven run may have merged", "base", [{ "app.json": "[]" }, { "app.json": "{}" }]],
  ];
  for (const [name, side, commits] of cases) {
    const { proven, commit, onBase, ask } = pullRequest();
    for (const files of commits) (side === "head" ? commit : onBase)(files);
    assert.equal(ask([{ head: proven }]), false, name);
  }
});

test("no record of both passing on this pull request compiles", () => {
  const { proven, commit, ask } = pullRequest();
  commit({ "app.ts": "1" });
  for (const runs of [[], [{ head: proven, ios: "failure" }], [{ head: proven, android: "cancelled" }], [{ head: proven, pr: 8 }], [{ head: proven, at: "2026-01-01T00:00:00Z" }]]) assert.equal(ask(runs), false, JSON.stringify(runs));
});

test("a rebase, a changed base branch, a stale checkout, a failed lookup or another event compiles", () => {
  const { at, proven, commit, ask } = pullRequest();
  commit({ "app.ts": "1" });
  const runs = [{ head: proven }];
  assert.equal(ask(runs), true);
  assert.equal(ask(runs, { baseMoved: true }), false);
  assert.equal(ask(runs, { eventHead: proven }), false);
  assert.equal(ask(runs, { eventName: "push" }), false);
  assert.equal(ask(runs, { hub: () => { throw new Error("HTTP 502"); } }), false);
  at(["switch", "-q", "pr"]);
  at(["reset", "-q", "--soft", "main"]);
  commit({});
  assert.equal(ask(runs), false, "rebased");
});

test("scope.mjs turns the compiles off only when they are proven", () => {
  const { at, proven, commit } = pullRequest();
  commit({ "app.ts": "1" });
  assert.ok(outputs(`${proven}^`, at, () => false).includes("native=true"));
  assert.ok(outputs(`${proven}^`, at, () => true).includes("native=false"));
});

test("the compiles are looked up by the names ci.yml gives them", () => {
  const { jobs } = loadWorkflow("ci.yml");
  assert.deepEqual([jobs["android-build"]?.name, jobs["ios-build"]?.name], [...COMPILES]);
});
