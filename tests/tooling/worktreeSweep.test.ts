import { test, describe, afterEach } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { git as gitAt } from "../../scripts/lib/cli.mjs";
import { sweep } from "../../tools/agent/worktrees.mjs";

let root: string | null = null;
afterEach(() => {
  if (root) fs.rmSync(root, { recursive: true, force: true });
  root = null;
});

const sh = (cwd: string, ...args: string[]) => execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });

/** A repository with one worktree under `.worktrees/` per name, each on a branch of that name. */
function repoWith(names: string[]) {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "murlan-sweep-")));
  const repo = path.join(root, "repo");
  fs.mkdirSync(repo);
  sh(repo, "init", "-q", "-b", "main");
  sh(repo, "config", "user.email", "t@example.com");
  sh(repo, "config", "user.name", "t");
  fs.writeFileSync(path.join(repo, ".gitignore"), ".worktrees/\n");
  sh(repo, "add", ".gitignore");
  sh(repo, "commit", "-qm", "x");
  for (const name of names) sh(repo, "worktree", "add", "-q", "-b", name, path.join(".worktrees", name));
  const head = { sha: sh(repo, "rev-parse", "HEAD").trim() };
  return { repo, merged: { state: "closed", merged_at: "2026-01-01T00:00:00Z", head }, closed: { state: "closed", head }, at: (name: string) => path.join(repo, ".worktrees", name), left: () => fs.readdirSync(path.join(repo, ".worktrees")).sort() };
}

/** GitHub's answer for each branch: its pull requests as REST lists them, or a throw. */
const ghWith = (prs: Record<string, { state: string; merged_at?: string; head?: { sha: string } } | "down">) => (args: string[]) => {
  const branch = /head=[^&]*%3A([^&]+)/.exec(String(args.at(-1)))?.[1] ?? "";
  const pr = prs[branch];
  if (pr === "down") throw Object.assign(new Error("gh failed"), { stderr: "HTTP 502\n" });
  return JSON.stringify(pr ? [{ number: 1, ...pr }] : []);
};

describe("the sweep", () => {
  test("removes only a clean worktree whose pull request is finished, and keeps its branch", () => {
    const r = repoWith(["merged", "closed", "open", "none", "unread", "dirty", "locked", "detached", "reused", "gone", "outer"]);
    fs.writeFileSync(path.join(r.at("dirty"), "new.txt"), "work");
    sh(r.repo, "worktree", "lock", r.at("locked"));
    sh(r.at("detached"), "checkout", "-q", "--detach");
    sh(r.at("reused"), "commit", "-q", "--allow-empty", "-m", "new work on an old name");
    fs.rmSync(r.at("gone"), { recursive: true });
    sh(r.at("outer"), "worktree", "add", "-q", "-b", "inner", path.join(".worktrees", "inner"));
    fs.writeFileSync(path.join(r.at("outer"), ".worktrees", "inner", "new.txt"), "work");
    const { merged, closed } = r;
    const gh = ghWith({ merged, closed, open: { state: "open" }, unread: "down", dirty: merged, locked: merged, detached: merged, reused: merged, outer: merged });

    const planned = sweep({ dryRun: true, git: gitAt(r.repo), gh });
    assert.equal(r.left().length, 10, "a dry run removes nothing");
    assert.match(planned.join("\n"), /^merged: would remove/m);
    assert.match(planned.join("\n"), /^outer: kept/m);

    const said = sweep({ git: gitAt(r.repo), gh }).join("\n");
    assert.deepEqual(r.left(), ["detached", "dirty", "locked", "none", "open", "outer", "reused", "unread"], said);
    assert.match(sh(r.repo, "worktree", "list"), /gone/, "git's record may hold the only name of a detached commit");
    assert.match(said, /^unread: kept, HTTP 502$/m);
    assert.match(sh(r.repo, "branch", "--list", "merged"), /merged/);
  });

  test("a directory git has no registration for is kept while it holds a file", () => {
    const r = repoWith([]);
    fs.mkdirSync(r.at("clone"), { recursive: true });
    fs.writeFileSync(path.join(r.at("clone"), "work.txt"), "work");
    assert.match(sweep({ git: gitAt(r.repo), gh: ghWith({}) }).join("\n"), /^clone: kept, .*holds files$/m);
    assert.deepEqual(r.left(), ["clone"]);
  });

  test("a moved checkout loses no worktree", () => {
    const r = repoWith(["open"]);
    fs.writeFileSync(path.join(r.at("open"), "new.txt"), "work");
    const moved = path.join(root!, "moved");
    fs.renameSync(r.repo, moved);
    sweep({ git: gitAt(moved), gh: ghWith({ open: r.merged }) });
    assert.ok(fs.existsSync(path.join(moved, ".worktrees", "open", "new.txt")));
    assert.match(sh(moved, "worktree", "list"), /\[open\]/);
  });

  test("an empty shell git has no registration for goes, and what a link in it points at does not", () => {
    const r = repoWith(["open"]);
    const install = path.join(root!, "install");
    fs.mkdirSync(install);
    fs.writeFileSync(path.join(install, "tsc"), "the install");
    fs.mkdirSync(r.at("orphan"));
    fs.symlinkSync(install, path.join(r.at("orphan"), "linked"), "junction");

    sweep({ git: gitAt(r.repo), gh: ghWith({ open: { state: "open" } }) });
    assert.deepEqual(r.left(), ["open"]);
    assert.equal(fs.readFileSync(path.join(install, "tsc"), "utf8"), "the install");
  });

  test("a directory that will not go is said, and the rest of the sweep still runs", (t) => {
    const r = repoWith([]);
    for (const name of ["held", "free"]) fs.mkdirSync(r.at(name), { recursive: true });
    const real = fs.rmSync;
    const rm = t.mock.method(fs, "rmSync", (p: string, o: fs.RmOptions) => {
      if (path.basename(p) === "held") throw Object.assign(new Error("EBUSY"), { code: "EBUSY" });
      return real(p, o);
    });
    const said = sweep({ git: gitAt(r.repo), gh: ghWith({}) }).join("\n");
    rm.mock.restore();
    assert.match(said, /^held: could not be removed, EBUSY$/m);
    assert.deepEqual(r.left(), ["held"]);
  });
});
