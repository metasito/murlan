// tests/tooling/prePush.test.ts — .githooks/pre-push refuses a push on a red typecheck or scan, and steps
// aside only where there is nothing to check with.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { cacheEntry, cachePath } from "../../tools/loop/agent-check.mjs";

const repoRoot = path.resolve(import.meta.dirname, "..", "..");
const HOOK = ".githooks/pre-push";
const BRANCH = "refs/heads/x 1 refs/heads/x 2\n";
const { GIT_DIR: _dir, GIT_INDEX_FILE: _index, GIT_WORK_TREE: _tree, ...env } = process.env;

/** The hook in a repository of its own, whose typecheck and tests exit as told, and where agent:check passed `stamped`; `null` leaves out node_modules. */
function push(codes: { typecheck: number; tests: number } | null, refs = BRANCH, stamped: string[] = []) {
  const dir = mkdtempSync(path.join(tmpdir(), "pre-push-"));
  const put = (file: string, text: string) => {
    mkdirSync(path.join(dir, path.dirname(file)), { recursive: true });
    writeFileSync(path.join(dir, file), text);
  };
  try {
    put("tests/tooling/x.test.ts", "");
    if (codes) {
      put("node_modules/typescript7/bin/tsc", `process.exit(${codes.typecheck});`);
      put("scripts/nodeTest.mjs", `process.exit(process.argv.includes("tests/tooling/x.test.ts") ? ${codes.tests} : 9);`);
    }
    execFileSync("git", ["init", "-q"], { cwd: dir, env });
    put("tools/loop/agent-check.mjs", `export * from ${JSON.stringify(pathToFileURL(path.join(repoRoot, "tools", "loop", "agent-check.mjs")).href)};`);
    writeFileSync(cachePath(dir), JSON.stringify(Object.fromEntries(stamped.map((sha) => [sha, cacheEntry({ failed: [], head: sha, clean: true })]))));
    execFileSync("git", ["add", "--", "tests"], { cwd: dir, env });
    mkdirSync(path.join(dir, ".githooks"));
    copyFileSync(path.join(repoRoot, HOOK), path.join(dir, HOOK));
    return spawnSync("bash", [HOOK], { cwd: dir, env, input: refs, encoding: "utf8" });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test("the push goes through only when the typecheck and the scans both pass", () => {
  assert.equal(push({ typecheck: 0, tests: 0 }).status, 0);
  assert.equal(push({ typecheck: 1, tests: 0 }).status, 1);
  assert.equal(push({ typecheck: 0, tests: 1 }).status, 1);
});

test("a clone with no node_modules pushes, and is told nothing was checked", () => {
  const { status, stderr } = push(null);
  assert.equal(status, 0, stderr);
  assert.match(stderr, /nothing was checked/);
});

test("a push that only deletes a branch checks nothing", () => {
  assert.equal(push({ typecheck: 1, tests: 1 }, "(delete) 0 refs/heads/x 2\n").status, 0);
});

test("only a push whose every commit agent:check passed skips the checks", () => {
  const red = { typecheck: 1, tests: 1 };
  const two = "refs/heads/a aaa refs/heads/a 0\nrefs/heads/b bbb refs/heads/b 0\n";
  assert.equal(push(red, two, ["aaa", "bbb"]).status, 0);
  assert.equal(push(red, two, ["aaa"]).status, 1);
  assert.equal(push(red, `(delete) 0 refs/heads/x 2\n${two}`, ["aaa", "bbb"]).status, 0);
});

test("git can run it: a hook that is not executable is skipped with a warning", () => {
  assert.match(execFileSync("git", ["ls-files", "-s", "--", HOOK], { cwd: repoRoot, encoding: "utf8" }), /^100755 /);
});
