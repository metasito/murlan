// tools/loop/tests/workspace.test.ts
import { test, describe, afterEach } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { importUnderShellGuard } from "../../../tests/helpers/importShellGuard.ts";
import { housekeeping, sweep, workspacePort, worktreeOf } from "../workspace.mjs";
import { park } from "../park.mjs";
import { fakeTracker } from "../tracker.mjs";
import { checkoutRoot, reap as realReap } from "../reap.mjs";

// Named for the shape rather than the case: a test file joining the install's literal name trips
// the scanner in tests/tooling/handBuiltNodeModulesPaths.test.ts.
const LINK = "linked-install";

let roots: string[] = [];
afterEach(() => {
  for (const r of roots) fs.rmSync(r, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
  roots = [];
});

const run = (cwd: string, ...args: string[]) =>
  execFileSync("git", ["-C", cwd, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });

/** Every call the code under test makes, made for real against the scratch repository. */
function spyGit(repo: string, refuse: Record<string, string> = {}) {
  const calls: string[] = [];
  const git = (args: string[]) => {
    calls.push(args.join(" "));
    const target = args.at(-1) ?? "";
    if (args[0] === "worktree" && args[1] === "remove" && refuse[path.basename(target)]) {
      throw Object.assign(new Error("Command failed: git worktree remove"), { stderr: refuse[path.basename(target)] });
    }
    return run(repo, ...args);
  };
  return { git, calls, removals: () => calls.filter((c) => c.startsWith("worktree remove")) };
}

/** A shared checkout on `main`, with `.worktrees/` ignored as the real one ignores it. */
function scratchRepo() {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "murlan-ws-")));
  roots.push(root);
  const repo = path.join(root, "repo");
  fs.mkdirSync(repo);
  run(repo, "init", "--quiet", "--initial-branch", "main");
  run(repo, "config", "user.email", "t@example.com");
  run(repo, "config", "user.name", "t");
  fs.writeFileSync(path.join(repo, ".gitignore"), `.worktrees\n${LINK}\n`);
  fs.writeFileSync(path.join(repo, "theme.ts"), "export {};\n");
  run(repo, "add", "--", ".gitignore", "theme.ts");
  run(repo, "commit", "--quiet", "-m", "init");
  return { root, repo };
}

function ticketTree(repo: string, n: number, { detached = false } = {}) {
  const dir = path.join(repo, ".worktrees", `agent-${n}`);
  if (detached) run(repo, "worktree", "add", "--quiet", "--detach", dir);
  else run(repo, "worktree", "add", "--quiet", "-b", `agent/${n}-x`, dir);
  return dir;
}

/** An install outside the repository, holding the file a followed link would delete. */
function scratchInstall(root: string) {
  const install = path.join(root, "install");
  fs.mkdirSync(install);
  fs.writeFileSync(path.join(install, "tsc"), "the install");
  return install;
}

function linkInto(install: string, dir: string) {
  try {
    fs.symlinkSync(install, path.join(dir, LINK), "junction");
  } catch {
    // No link on this platform; the removal is still under test.
  }
}

type Issue = { state: string; labels: string[] } | Error;

/** `prs` is each branch's newest pull request state; a branch absent from it has none. */
function fakeGh(issues: Record<number, Issue>, prs: Record<string, string> = {}) {
  const asked: number[] = [];
  const gh = (args: string[]) => {
    const path = args[args.length - 1];
    if (path.includes("/pulls?")) {
      const head = decodeURIComponent(/[?&]head=([^&]+)/.exec(path)?.[1] ?? "").replace(/^[^:]+:/, "");
      const state = prs[head];
      return JSON.stringify(state ? [{ number: 1, state: state === "MERGED" ? "closed" : state.toLowerCase(), merged_at: state === "MERGED" ? "2026-01-01T00:00:00Z" : null, head: { ref: head } }] : []);
    }
    const n = Number(/\/issues\/(\d+)$/.exec(path)?.[1]);
    asked.push(n);
    const issue = issues[n];
    if (!issue) throw new Error(`no fixture for #${n}`);
    if (issue instanceof Error) throw issue;
    return JSON.stringify({ state: issue.state, labels: issue.labels.map((name) => ({ name })) });
  };
  return { gh, asked };
}

const CLOSED = { state: "CLOSED", labels: [] };
const CLAIMED = { state: "OPEN", labels: ["ready-for-agent", "in-progress"] };
const registered = (repo: string, dir: string) =>
  run(repo, "worktree", "list", "--porcelain").includes(`worktree ${dir.replace(/\\/g, "/")}`);
const hasRef = (repo: string, ref: string) => {
  try {
    run(repo, "rev-parse", "--verify", "--quiet", ref);
    return true;
  } catch {
    return false;
  }
};

describe("sweep: a leftover ticket worktree goes only by a removal that does not force", () => {
  test("a closed issue's worktree is removed without --force, and its branch stays", () => {
    const { repo } = scratchRepo();
    const dir = ticketTree(repo, 7);
    const { git, calls, removals } = spyGit(repo);

    const row = sweep({ git, gh: fakeGh({ 7: CLOSED }).gh });

    assert.equal(calls[0], "worktree prune", "git's own prune runs first");
    assert.equal(removals().length, 1);
    assert.doesNotMatch(removals()[0], /--force/, "the sweep never forces");
    assert.equal(fs.existsSync(dir), false);
    assert.equal(registered(repo, dir), false);
    assert.ok(hasRef(repo, "refs/heads/agent/7-x"), "the branch is what claim.mjs rebuilds from");
    assert.equal(row?.state, "done");
    assert.match(row?.detail ?? "", /removed agent-7/);
  });

  test("an open issue that lost its claim is swept once its branch has a pull request or is merged", () => {
    const { repo } = scratchRepo();
    const [reviewed, merged] = [ticketTree(repo, 8), ticketTree(repo, 24)];
    run(repo, "-C", reviewed, "commit", "--quiet", "--allow-empty", "-m", "unmerged work");
    run(repo, "update-ref", "refs/remotes/origin/main", "HEAD");
    const lost = { state: "OPEN", labels: ["ready-for-human"] };
    sweep({ git: spyGit(repo).git, gh: fakeGh({ 8: lost, 24: lost }, { "agent/8-x": "CLOSED" }).gh });
    assert.deepEqual([reviewed, merged].map((dir) => fs.existsSync(dir)), [false, false]);
  });

  /** One tree each, holding what only it holds: every one is still on disk after, with the reason said. */
  const KEPT: [what: string, issue: Issue, hold: (repo: string, dir: string) => unknown, says: RegExp, detached?: boolean][] = [
    [
      "an open issue that lost its claim, unmerged and with no pull request",
      { state: "OPEN", labels: ["ready-for-agent"] },
      (repo, dir) => {
        run(repo, "-C", dir, "commit", "--quiet", "--allow-empty", "-m", "unmerged work");
        run(repo, "update-ref", "refs/remotes/origin/main", "main");
      },
      /agent-7: kept — unmerged, no pull request found/,
    ],
    ["uncommitted work", CLOSED, (_repo, dir) => fs.writeFileSync(path.join(dir, "notes.txt"), "unsaved"), /agent-7: kept — .*uncommitted/],
    ["uncommitted work on a detached HEAD", CLOSED, (_repo, dir) => fs.writeFileSync(path.join(dir, "notes.txt"), "unsaved"), /agent-7: kept — .*uncommitted/, true],
    ["commits only a detached HEAD reaches", CLOSED, (repo, dir) => run(repo, "-C", dir, "commit", "--quiet", "--allow-empty", "-m", "x"), /agent-7: kept — detached HEAD/, true],
    ["a lock", CLOSED, (repo, dir) => run(repo, "worktree", "lock", dir), /agent-7: kept — .*locked/],
    ["an issue that cannot be read", new Error("gh: connection reset"), () => {}, /agent-7.*connection reset/],
  ];
  for (const [what, issue, hold, says, detached] of KEPT) {
    test(`kept, and named for a person, by a real run and a dry one: ${what}`, () => {
      const { repo } = scratchRepo();
      const dir = ticketTree(repo, 7, { detached });
      hold(repo, dir);
      const had = fs.readdirSync(dir);
      const { git, removals } = spyGit(repo);
      const { gh, asked } = fakeGh({ 7: issue });
      for (const dryRun of [true, false]) {
        const row = sweep({ dryRun, git, gh });
        assert.equal(row?.state, "warned");
        assert.match(row?.note ?? "", says);
        assert.doesNotMatch(row?.detail ?? "", /would remove/);
      }
      assert.deepEqual(removals(), []);
      assert.deepEqual(fs.readdirSync(dir), had);
      if (detached) assert.deepEqual(asked, [], "a detached HEAD is not the tracker's to clear");
    });
  }

  test("a worktree git cannot read is kept with git's reason, and the sweep goes on to the next", () => {
    const { repo } = scratchRepo();
    const held = ticketTree(repo, 26);
    const next = ticketTree(repo, 27);
    const { git: real } = spyGit(repo);
    const git = (args: string[]) => {
      if (args.includes("status") && args.some((a) => a.endsWith("agent-26"))) {
        throw Object.assign(new Error("Command failed: git status"), { stderr: "fatal: detected dubious ownership in repository" });
      }
      return real(args);
    };
    const row = sweep({ git, gh: fakeGh({ 26: CLOSED, 27: CLOSED }).gh });
    assert.ok(fs.existsSync(held));
    assert.equal(fs.existsSync(next), false);
    assert.equal(row?.state, "warned");
    assert.match(row?.note ?? "", /agent-26: kept — fatal: detected dubious ownership/);
  });

  test("a claimed ticket's worktree is kept, and says nothing", () => {
    const { repo } = scratchRepo();
    const dir = ticketTree(repo, 9);
    const { git, removals } = spyGit(repo);
    assert.equal(sweep({ git, gh: fakeGh({ 9: CLAIMED }).gh }), null);
    assert.deepEqual(removals(), []);
    assert.ok(fs.existsSync(dir));
  });

  test("the pinned ticket's worktree is never swept, nor its issue read", () => {
    const { repo } = scratchRepo();
    const dir = ticketTree(repo, 10);
    const { gh, asked } = fakeGh({ 10: CLOSED });
    assert.equal(sweep({ pinned: 10, git: spyGit(repo).git, gh }), null);
    assert.deepEqual(asked, []);
    assert.ok(fs.existsSync(dir));
  });

  test("the tracker is asked with a bound, so a wedged gh cannot hold the pass", () => {
    const { repo } = scratchRepo();
    ticketTree(repo, 18);
    const bounds: unknown[] = [];
    const gh = (args: string[], opts?: { timeout?: number }) => {
      bounds.push(opts?.timeout);
      return JSON.stringify({ state: "OPEN", labels: [{ name: "in-progress" }] });
    };
    sweep({ git: spyGit(repo).git, gh });
    assert.equal(bounds.length, 1);
    assert.ok(Number(bounds[0]) > 0 && Number(bounds[0]) <= 60_000, `unbounded: ${bounds[0]}`);
  });

  test("a locked worktree's links stay attached", () => {
    const { root, repo } = scratchRepo();
    const dir = ticketTree(repo, 15);
    linkInto(path.join(root, "install"), dir);
    const linked = fs.readdirSync(dir).includes(LINK);
    run(repo, "worktree", "lock", dir);
    sweep({ git: spyGit(repo).git, gh: fakeGh({ 15: CLOSED }).gh });
    if (linked) assert.ok(fs.lstatSync(path.join(dir, LINK)).isSymbolicLink());
  });

  test("a removal git refuses keeps the worktree, and the row carries git's reason", () => {
    const { repo } = scratchRepo();
    const dir = ticketTree(repo, 14);
    const refusal = "fatal: '.worktrees/agent-14' contains modified or untracked files, use --force to delete it";
    const row = sweep({ git: spyGit(repo, { "agent-14": refusal }).git, gh: fakeGh({ 14: CLOSED }).gh });
    assert.ok(fs.existsSync(dir));
    assert.equal(row?.state, "warned");
    assert.match(row?.note ?? "", /contains modified or untracked files/);
  });

  test("a closed ticket's install link is detached, never followed", () => {
    const { root, repo } = scratchRepo();
    const install = scratchInstall(root);
    const dir = ticketTree(repo, 19);
    linkInto(install, dir);
    sweep({ git: spyGit(repo).git, gh: fakeGh({ 19: CLOSED }).gh });
    assert.equal(fs.existsSync(dir), false);
    assert.equal(fs.readFileSync(path.join(install, "tsc"), "utf8"), "the install");
  });

  test("a worktree outside the loop's namespace, or misnamed in it, is never touched", () => {
    const { root, repo } = scratchRepo();
    const elsewhere = path.join(root, "elsewhere", "agent-16");
    run(repo, "worktree", "add", "--quiet", "-b", "agent/16-x", elsewhere);
    const misnamed = path.join(repo, ".worktrees", "fix-971");
    run(repo, "worktree", "add", "--quiet", "-b", "fix-971", misnamed);
    const { gh, asked } = fakeGh({});
    const { git, removals } = spyGit(repo);
    assert.equal(sweep({ git, gh }), null);
    assert.deepEqual(asked, []);
    assert.deepEqual(removals(), []);
  });

  test("a registration whose directory vanished is git's own prune to drop, not the tracker's", () => {
    const { repo } = scratchRepo();
    const dir = ticketTree(repo, 20);
    fs.rmSync(dir, { recursive: true, force: true });
    const { gh, asked } = fakeGh({});
    sweep({ git: spyGit(repo).git, gh });
    assert.deepEqual(asked, []);
    assert.equal(registered(repo, dir), false);
  });

  test("--dry-run names what it would remove and removes nothing", () => {
    const { repo } = scratchRepo();
    const dir = ticketTree(repo, 21);
    const { git, removals } = spyGit(repo);
    const row = sweep({ dryRun: true, git, gh: fakeGh({ 21: CLOSED }).gh });
    assert.deepEqual(removals(), []);
    assert.ok(fs.existsSync(dir));
    assert.match(row?.detail ?? "", /would remove agent-21/);
  });
});

describe("sweep: a directory git no longer registers (#377)", () => {
  test("is detached and removed, and what it linked to survives", () => {
    const { root, repo } = scratchRepo();
    const install = scratchInstall(root);
    const orphan = path.join(repo, ".worktrees", "agent-17");
    fs.mkdirSync(orphan, { recursive: true });
    fs.writeFileSync(path.join(orphan, "left.txt"), "x");
    linkInto(install, orphan);
    const row = sweep({ git: spyGit(repo).git, gh: fakeGh({}).gh });
    assert.equal(fs.existsSync(orphan), false);
    assert.equal(fs.readFileSync(path.join(install, "tsc"), "utf8"), "the install");
    assert.match(row?.note ?? "", /agent-17/);
  });

  test("one a process holds open is reported as going when it exits; any other failure keeps it", (t) => {
    const { repo } = scratchRepo();
    const codes: Record<string, string> = { "agent-31": "EBUSY", "agent-32": "EACCES", "agent-33": "ENOTEMPTY" };
    for (const name of Object.keys(codes)) fs.mkdirSync(path.join(repo, ".worktrees", name), { recursive: true });
    const rm = t.mock.method(fs, "rmSync", (p: string) => {
      throw Object.assign(new Error(`cannot remove ${p}`), { code: codes[path.basename(p)] });
    });
    const row = sweep({ git: spyGit(repo).git, gh: fakeGh({}).gh });
    rm.mock.restore();
    assert.equal(row?.state, "warned");
    assert.equal(row?.detail, "removed agent-31 · kept agent-32, agent-33");
    assert.match(row?.note ?? "", /agent-31: unregistered, and held open by another process/);
    for (const name of ["agent-32", "agent-33"]) assert.match(row?.note ?? "", new RegExp(`${name}: could not be removed — cannot remove`));
  });
});

type Row = { label: string; state: string; detail?: string; note?: string; ms?: number };

const SAW_NOTHING = { took: 0, blind: null };

describe("housekeeping", () => {
  const base = (repo: string, over: Record<string, unknown> = {}) => ({
    pinned: null,
    git: spyGit(repo).git,
    gh: fakeGh({}).gh,
    reap: async () => SAW_NOTHING,
    checkMain: () => null,
    drift: () => [],
    say: () => {},
    ...over,
  });

  test("a throw inside housekeeping stops the run with its reason", async () => {
    const r = await housekeeping({
      pinned: null,
      git: () => {
        throw new Error("boom");
      },
      gh: () => "",
      reap: async () => SAW_NOTHING,
      checkMain: () => null,
      say: () => {},
    });
    assert.equal(r.verdict, "stop");
    assert.match(r.why ?? "", /boom/);
  });

  test("a clean machine is ok and prints nothing", async () => {
    const { repo } = scratchRepo();
    const said: unknown[] = [];
    const r = await housekeeping(base(repo, { say: (row: unknown) => said.push(row) }));
    assert.equal(r.verdict, "ok");
    assert.deepEqual(said, []);
  });

  test("uncommitted tracked work in the shared checkout holds, naming the file, and nothing after it runs", async () => {
    const { repo } = scratchRepo();
    fs.writeFileSync(path.join(repo, "theme.ts"), "export const x = 1;\n");
    const ran: string[] = [];
    const r = await housekeeping(base(repo, { reap: async () => (ran.push("reap"), SAW_NOTHING), checkMain: () => (ran.push("main"), null) }));
    assert.equal(r.verdict, "hold");
    assert.match(r.why ?? "", /uncommitted/);
    assert.match((r.rows.at(-1) as Row).note ?? "", /theme\.ts/);
    assert.deepEqual(ran, []);
  });

  test("an untracked file in the shared checkout is not someone's change, and does not hold", async () => {
    const { repo } = scratchRepo();
    fs.writeFileSync(path.join(repo, "scratch.txt"), "x");
    assert.equal((await housekeeping(base(repo))).verdict, "ok");
  });

  test("an install drifted from the lockfile holds, naming the package", async () => {
    const { repo } = scratchRepo();
    const read: string[] = [];
    const r = await housekeeping(
      base(repo, { drift: (root: string) => (read.push(root), [{ name: "react-native", installed: "0.81.5", locked: "0.86.3" }]) }),
    );
    assert.equal(r.verdict, "hold");
    assert.match((r.rows.at(-1) as Row).note ?? "", /react-native: installed 0\.81\.5, locked 0\.86\.3/);
    assert.deepEqual(read.map((p) => fs.realpathSync(p)), [repo], "the shared checkout's install, wherever this runs from");
  });

  test("a hand-made directory under .worktrees stops the run and says what to run", async () => {
    const { repo } = scratchRepo();
    run(repo, "worktree", "add", "--quiet", "-b", "fix-971", path.join(repo, ".worktrees", "fix-971"));
    fs.writeFileSync(path.join(repo, ".worktrees", "agent-1094.diff"), "a scratch file is not a worktree");
    const r = await housekeeping(base(repo));
    assert.equal(r.verdict, "stop");
    assert.match(r.why ?? "", /1 not made by the loop/);
    assert.match((r.rows.at(-1) as Row).note ?? "", /worktrees:remove -- .*fix-971/);
  });

  test("the sweep runs first and main is read last", async () => {
    const { repo } = scratchRepo();
    const order: string[] = [];
    const { git: real } = spyGit(repo);
    const git = (args: string[]) => (args[1] === "prune" && order.push("sweep"), real(args));
    await housekeeping(base(repo, { git, reap: async () => (order.push("reap"), SAW_NOTHING), checkMain: () => (order.push("main"), null) }));
    assert.deepEqual(order, ["sweep", "reap", "main"]);
  });

  test("the pinned ticket reaches the sweep", async () => {
    const { repo } = scratchRepo();
    const dir = ticketTree(repo, 22);
    const { gh, asked } = fakeGh({ 22: CLOSED });
    await housekeeping(base(repo, { pinned: 22, gh }));
    assert.deepEqual(asked, []);
    assert.ok(fs.existsSync(dir));
  });

  test("what reap took is a row; nothing taken is none", async () => {
    const { repo } = scratchRepo();
    const said: Row[] = [];
    const r = await housekeeping(
      base(repo, {
        reap: async ({ say }: { say: (l: string) => void }) => (say("reap: killed node pid 7, 3.0h old, parent 1 is gone"), { took: 1, blind: null }),
        say: (row: Row) => said.push(row),
      }),
    );
    assert.equal(r.verdict, "ok");
    assert.deepEqual(said.map((s) => s.label), ["reap"]);
    assert.match(said[0].note ?? "", /pid 7/);
    assert.deepEqual((await housekeeping(base(repo, { reap: async ({ say }: { say: (l: string) => void }) => (say("reap: e2e port 5199 is free"), SAW_NOTHING) }))).rows, []);
  });

  test("the real reap's refusal to kill without a table reaches the row as its blind reason", async () => {
    const { repo } = scratchRepo();
    // Never a live pid on either platform, so a regressed refusal cannot take anything real.
    const pid = 999_999_996;
    const orphan = { pid, ppid: pid - 4, name: "node", commandLine: `node ${checkoutRoot()}/node_modules/jest/bin/jest.js`, startedAt: Date.now() - 3 * 3_600_000 };
    let reads = 0;
    const readTable = () => ({
      rows: reads++ === 0 ? [{ pid: process.pid, ppid: 0, name: "node", commandLine: "node reap", startedAt: Date.now() }, orphan] : [orphan],
      blind: null,
    });
    const r = await housekeeping(base(repo, { reap: (io: object) => realReap({ stale: true, ...io, readTable }) }));
    const row = r.rows.at(-1) as Row;
    assert.ok(reads >= 2, "killPid re-reads the table before it kills");
    assert.deepEqual([row.label, row.state], ["reap", "warned"]);
    assert.match(row.detail ?? "", new RegExp(`refused to kill pid ${pid} — no process table shows this reaper`));
  });

  test("a reap that could not see the processes is a warning row, never silence", async () => {
    const { repo } = scratchRepo();
    const r = await housekeeping(base(repo, { reap: async () => ({ took: 0, blind: "pwsh gave no process table, so this sweep takes nothing" }) }));
    assert.equal(r.verdict, "ok");
    const row = r.rows.at(-1) as Row;
    assert.deepEqual([row.label, row.state], ["reap", "warned"]);
    assert.match(row.detail ?? "", /pwsh gave no process table/);
  });

  test("a red main is a warning, never a refusal, and it comes last", async () => {
    const { repo } = scratchRepo();
    const filed = { state: "filed", why: "Typecheck and tests failed", url: "https://github.com/metasito/murlan/issues/5", title: "t" };
    const r = await housekeeping(base(repo, { checkMain: () => filed }));
    assert.equal(r.verdict, "ok");
    const last = r.rows.at(-1) as Row;
    assert.deepEqual([last.label, last.state], ["main", "warned"]);
    assert.match(last.note ?? "", /issues\/5/);
  });

  test("an answer main has not settled says nothing", async () => {
    const { repo } = scratchRepo();
    const r = await housekeeping(base(repo, { checkMain: () => ({ state: "unknown", why: "still running" }) }));
    assert.deepEqual(r.rows, []);
  });

  test("every row is timed and reaches the screen as it is made", async () => {
    const { repo } = scratchRepo();
    const said: Row[] = [];
    await housekeeping(base(repo, { drift: () => [{ name: "x", installed: "1", locked: "2" }], say: (row: Row) => said.push(row) }));
    assert.equal(said.length, 1);
    assert.equal(typeof said[0].ms, "number");
  });
});

describe("importing the module", () => {
  test("never shells out to git or gh", () => {
    const { shelledOutTo } = importUnderShellGuard(new URL("../workspace.mjs", import.meta.url).href);
    assert.equal(shelledOutTo, null);
  });
});

describe("workspacePort's disk, under its root", () => {
  const port = () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "ws-port-"));
    roots.push(root);
    return { root, ws: workspacePort({ root, git: () => "", events: {} as never }) };
  };

  test("a park request names one ticket, and clearing it leaves the file gone", () => {
    const { root, ws } = port();
    assert.equal(ws.parkAsked(42), false);
    fs.writeFileSync(path.join(root, ".loop-park"), "42\n");
    assert.deepEqual([ws.parkAsked(42), ws.parkAsked(41)], [true, false]);
    ws.clearParkAsk();
    assert.equal(fs.existsSync(path.join(root, ".loop-park")), false);
  });

  // The log a park posts is on a public issue and in the ledger: the repo's path, never this machine's.
  test("a CI log is offered only when it is on disk, by its path in the repo, and the park note posts that", () => {
    const { root, ws } = port();
    assert.equal(ws.ciLog(42), null);
    fs.mkdirSync(path.join(root, ".loop-logs"));
    fs.writeFileSync(path.join(root, ".loop-logs", "ci-42.log"), "red");
    const log = ws.ciLog(42);
    assert.equal(log, path.join(".loop-logs", "ci-42.log"));
    let body = "";
    park(42, { phase: "E", why: "CI is red", log: log!, cwd: null, branch: "agent/42-x", dirty: false, run: () => "", tracker: fakeTracker(), write: (_file: string, text: string) => void (body = text) });
    assert.match(body, /- log: `\.loop-logs[\\/]ci-42\.log`/);
    assert.ok(!body.includes(root), body);
  });

  // The supervisor's cwd is ROOT only because its CLI says so; a port given a root reads that root.
  test("every member reads its root, not the process's cwd", async () => {
    const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "ws-root-")));
    roots.push(root);
    const at = (...p: string[]) => path.join(root, ...p);
    const gitIn = (dir: string) => (args: string[]) =>
      execFileSync("git", ["-c", "user.email=t@t", "-c", "user.name=t", ...args], { cwd: dir, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
    const git = gitIn(root);
    git(["init", "-q", "-b", "rooted-here"]);
    fs.writeFileSync(at(".gitignore"), ".worktrees/\n.loop-logs/\n");
    git(["add", ".gitignore"]);
    git(["commit", "-q", "-m", "base"]);
    // A clone of the root, to fast-forward from it.
    git(["clone", "-q", root, at(".worktrees", "agent-8")]);
    git(["commit", "-q", "--allow-empty", "-m", "moved"]);
    fs.writeFileSync(at("stray.txt"), "x");
    fs.mkdirSync(at(".loop-logs"));
    fs.writeFileSync(at(".loop-logs", "ci-9.log"), "red");
    fs.writeFileSync(at(".loop-stop"), "");
    fs.writeFileSync(at(".loop-park"), "9\n");
    assert.notEqual(path.resolve(process.cwd()), root);

    const said: string[] = [];
    const housekept: { pinned: number | null; top: string }[] = [];
    const events = { log: (m: string) => said.push(m), step: () => {} };
    const ws = workspacePort({
      root,
      git,
      events,
      housekeep: async ({ pinned, git: g }: { pinned: number | null; git: (args: string[]) => string }) => {
        housekept.push({ pinned, top: g(["rev-parse", "--show-toplevel"]).trim() });
        return { rows: [], verdict: "ok" };
      },
    } as never);
    assert.equal(ws.derive().branch, "rooted-here", "derive");
    assert.equal(ws.standing(), null, "standing");
    // Only now a linked worktree to remove: a live agent worktree is a run, which derive() reads the tracker for.
    git(["worktree", "add", "-q", ".worktrees/agent-9", "-b", "agent/9-x"]);
    assert.match(ws.sharedCheckoutDirty(), /stray\.txt/, "sharedCheckoutDirty");
    assert.equal(ws.ciLog(9), path.join(".loop-logs", "ci-9.log"), "ciLog");
    assert.equal(ws.stopFile(), true, "stopFile");
    assert.deepEqual([ws.parkAsked(9), ws.parkAsked(8)], [true, false], "parkAsked");
    ws.clearParkAsk();
    assert.equal(fs.existsSync(at(".loop-park")), false, "clearParkAsk");
    await ws.housekeeping(5);
    assert.deepEqual(housekept, [{ pinned: 5, top: root }], "housekeeping");
    ws.refreshWorktree(".worktrees/agent-8", "rooted-here");
    assert.equal(gitIn(at(".worktrees", "agent-8"))(["rev-parse", "HEAD"]), git(["rev-parse", "HEAD"]), "refreshWorktree");
    ws.remove(".worktrees/agent-9", 9);
    assert.deepEqual(said, [], "remove reported a failure");
    assert.equal(fs.existsSync(at(".worktrees", "agent-9")), false, "remove");
    assert.equal(git(["branch", "--list", "agent/9-x"]).trim(), "", "remove deletes the landed branch in the root");

    // standing() throwing is the one way to reach worktreeOf's fallback: the kept directory, under the root.
    fs.mkdirSync(at(".worktrees", "agent-7"));
    const broken = workspacePort({ root, git, events, read: () => { throw new Error("git is down"); } } as never);
    assert.deepEqual(broken.worktreeOf(7), { cwd: at(".worktrees", "agent-7"), branch: null, dirty: false, phase: null }, "worktreeOf");
  });

  test("a standing() that throws falls back to the worktree left on disk, and to none", () => {
    const kept = (n: number) => (n === 42 ? "/w/agent-42" : null);
    const throws = () => {
      throw new Error("git is down");
    };
    assert.deepEqual(worktreeOf(throws, 42, kept), { cwd: "/w/agent-42", branch: null, dirty: false, phase: null });
    assert.deepEqual(worktreeOf(throws, 41, kept), { cwd: null, branch: null, dirty: false, phase: null });
    assert.deepEqual(worktreeOf(() => ({ ticket: 42, cwd: "w", branch: "b", dirty: true }), 42), { cwd: "w", branch: "b", dirty: true, phase: null });
  });
});
