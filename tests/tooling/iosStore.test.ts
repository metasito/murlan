// tests/tooling/iosStore.test.ts — `npm run ios:store` uploads only a clean main whose CI passed, with no
// setting of the shell's own. The real script in a repository of its own, stopped at its first build step.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..", "..");
const SCRIPT = "scripts/store/ios-store.sh";
const { GIT_DIR: _dir, GIT_INDEX_FILE: _index, GIT_WORK_TREE: _tree, ...env } = process.env;
const PASSED = { check_runs: [{ status: "completed", conclusion: "success" }] };

function build({ launched = true, checks = PASSED as object | null, dirty = false, ahead = false } = {}) {
  const dir = mkdtempSync(path.join(tmpdir(), "ios-store-"));
  const repo = path.join(dir, "repo");
  const put = (file: string, text: string, mode?: number) => {
    mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    writeFileSync(path.join(dir, file), text, { mode });
  };
  const git = (...args: string[]) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", "-c", "commit.gpgsign=false", ...args], { cwd: repo, env, stdio: "pipe" });
  try {
    for (const tool of ["xcodebuild", "pod"]) put(`bin/${tool}`, "#!/bin/sh\n", 0o755);
    put("bin/npm", "#!/bin/sh\necho BUILDING; env | grep '^EXPO_' | sort\nexit 9\n", 0o755);
    put("bin/curl", checks ? `#!/bin/sh\ncat <<'JSON'\n${JSON.stringify(checks)}\nJSON\n` : "#!/bin/sh\nexit 22\n", 0o755);
    for (const file of ["app.json", "eas.json", SCRIPT]) {
      mkdirSync(path.dirname(path.join(repo, file)), { recursive: true });
      copyFileSync(path.join(root, file), path.join(repo, file));
    }
    put("repo/deploy/runtime.json", JSON.stringify({ launched }));
    git("init", "-q", "-b", "main");
    git("add", "-A");
    git("commit", "-qm", "one");
    git("clone", "-q", "--bare", repo, path.join(dir, "origin"));
    git("remote", "add", "origin", path.join(dir, "origin"));
    if (ahead) git("commit", "-qm", "two", "--allow-empty");
    if (dirty) put("repo/new.ts", "");
    const { stdout, stderr } = spawnSync("bash", [SCRIPT], {
      cwd: repo,
      encoding: "utf8",
      env: { ...env, PATH: `${path.join(dir, "bin")}${path.delimiter}${env.PATH}`, EXPO_PUBLIC_DIAGNOSTICS: "1", EXPO_PUBLIC_DOMAIN: "localhost" },
    });
    return { built: stdout.includes("BUILDING"), stdout, stderr };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test("a clean main with CI green is built, with eas.json's settings and no other", () => {
  const { stdout, stderr } = build();
  assert.equal(stdout, "BUILDING\nEXPO_NO_DOTENV=1\nEXPO_PUBLIC_DOMAIN=game.murlanroyale.com\n", stderr);
  assert.doesNotMatch(stderr, /WARNING/);
});

test("before launch it is built with a warning", () => {
  const { built, stderr } = build({ launched: false });
  assert.ok(built, stderr);
  assert.match(stderr, /WARNING: .*launched false/);
});

for (const [name, state, why] of [
  ["a changed checkout", { dirty: true }, /has changes/],
  ["a commit origin/main does not have", { ahead: true }, /not origin\/main/],
  ["a red gate", { checks: { check_runs: [{ status: "completed", conclusion: "failure" }] } }, /is 'failure'/],
  ["a gate still running", { checks: { check_runs: [{ status: "in_progress", conclusion: null }] } }, /is 'in_progress'/],
  ["a commit CI never ran on", { checks: { check_runs: [] } }, /is 'missing'/],
  ["no answer from GitHub", { checks: null }, /did not say/],
] as const) {
  test(`${name} is not built`, () => {
    const { built, stderr } = build(state);
    assert.equal(built, false);
    assert.match(stderr, why);
  });
}
