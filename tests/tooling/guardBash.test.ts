import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath, pathToFileURL } from "node:url";
import { check, gitAt } from "../../tools/agent/guard-bash.mjs";

const SCRIPT = fileURLToPath(new URL("../../tools/agent/guard-bash.mjs", import.meta.url));
const ROOT = fileURLToPath(new URL("../../", import.meta.url));

const REFS = new Set(["main", "HEAD", "origin/main", "HEAD~1"]);
const repo = {
  isRef: (arg: string) => REFS.has(arg),
  pathsClean: (paths: string[]) => !paths.some((p) => p.includes("dirty")),
  unmerged: (paths: string[]) => paths.length > 0 && paths.every((p) => p.includes("conflicted")),
  top: (dir?: string | null): string | null => resolve("/r", dir?.startsWith(".worktrees") ? dir : "."),
  cwd: (dir?: string | null): string => resolve("/r", dir ?? "."),
};
const guard = (cmd: string) => check(cmd, repo);

const ADD = /pathspec/;
const DISCARD = /Edit tool/;
const FORCE_DELETE = /before 2\.54\.0[\s\S]*worktrees:remove/;
const PIPED = /Piping a Playwright run/;

const SUITE = /whole suite by hand is blocked/;

const BLOCKED: [string, RegExp][] = [
  ...["npm test", "npm t", "npm test -- tests/x.test.ts", "npm run verify", "npm --prefix d run -s test", "npm run test:native", "npm run test:e2e", "git status && npm run test", "npm tst", "npm run --prefix d test"].map(
    (cmd): [string, RegExp] => [cmd, SUITE],
  ),
  ["git add -A", ADD],
  ["git add .", ADD],
  ["git add --all", ADD],
  ["git add -u", ADD],
  ["git commit -q -m x && git add -A", ADD],
  ["cd /c/repo && git add -A -- .", ADD],
  ["git -C d add -A", ADD],
  ["FOO=1 git add -A", ADD],
  ["for f in x; do git add .; done", ADD],
  ["echo x | xargs git add -A", ADD],
  ["env -u X git add -A", ADD],
  ['echo "$(git add -A)"', ADD],
  ["bash <<'EOF'\ngit add -A\nEOF", ADD],
  ["cat <<'EOF' | sh\ngit add -A\nEOF", ADD],
  ["iex @'\ngit add -A\n'@", ADD],
  ['pwsh -Command "git add -A"', ADD],
  ["bash <<< 'git add -A'", ADD],
  ["/usr/bin/git add -A", ADD],
  ["git.exe add -A", ADD],
  ["g\\it add -A", ADD],
  ["eval git add -A", ADD],
  ["$'\\x67it' add -A", ADD],
  ["`echo x`; echo `git add -A`", ADD],
  ["find / -iname node_modules", /require\.resolve/],
  ["find /c/ -name x", /require\.resolve/],
  ["find C:\\ -name x", /require\.resolve/],
  ["git checkout -- components/MenuLayout.tsx", DISCARD],
  ["git restore components/MenuLayout.tsx", DISCARD],
  ["git restore -- a.ts", DISCARD],
  ["npm test; git checkout -- a.ts b.ts", DISCARD],
  ["git checkout --  spaced.ts", DISCARD],
  ["git restore --staged --worktree a.ts", DISCARD],
  ["git restore --source=HEAD dirty.ts", DISCARD],
  ["git checkout .", DISCARD],
  ["git checkout a.tsx", DISCARD],
  ["git checkout main a.tsx", DISCARD],
  ["git checkout HEAD -- dirty.ts", DISCARD],
  ["git checkout -f main", DISCARD],
  ["git reset --hard", DISCARD],
  ["git reset --hard origin/main", DISCARD],
  ["git clean -fd", DISCARD],
  ["git clean --force", DISCARD],
  ["git switch --discard-changes main", DISCARD],
  ["git stash drop", DISCARD],
  ["git stash clear", DISCARD],
  ["for v in a; do p=x/$v.png; git cat-file blob HEAD:$p > $p; done", DISCARD],
  ["git show HEAD:dirty.ts > dirty.ts", DISCARD],
  ["git checkout --theirs -- dirty.ts", DISCARD],
  ["git checkout --theirs -- .", DISCARD],
  ["git checkout --theirs -- conflicted.ts dirty.ts", DISCARD],
  ["git -C .worktrees/agent-5 show HEAD:dirty.ts > .worktrees/agent-5/dirty.ts", DISCARD],
  ["p=dirty.ts; git show HEAD:dirty.ts > $p", DISCARD],
  ["cd sub && git show HEAD:a.ts > a.ts", DISCARD],
  ["git worktree remove .worktrees/w589 --force", FORCE_DELETE],
  ["git worktree remove --force .worktrees/w589", FORCE_DELETE],
  ["git worktree remove -f .worktrees/w589", FORCE_DELETE],
  ["npm test; git worktree remove .worktrees/x --force", FORCE_DELETE],
  ["git commit -m @'\nmsg\n'@; git worktree remove .worktrees/x --force", FORCE_DELETE],
  ["bash <<'EOF'\ngit worktree remove --force .worktrees/x\nEOF", FORCE_DELETE],
  ["rm -rf .worktrees/agent-7", FORCE_DELETE],
  ["rm -r --force ./.worktrees", FORCE_DELETE],
  ["Remove-Item -Recurse -Force .worktrees\\agent-7", FORCE_DELETE],
  ["ri -r C:\\repo\\.worktrees\\agent-7", FORCE_DELETE],
  ["cmd /c rmdir /s /q .worktrees\\agent-7", FORCE_DELETE],
  ["npx playwright test --config tests/e2e/playwright.config.ts a.spec.ts 2>&1 | tail -20", PIPED],
  ["npx playwright test | grep passed", PIPED],
  ["npx --yes playwright test a.spec.ts |& tee e2e.log", PIPED],
  ["node_modules/.bin/playwright.cmd test | tail", PIPED],
  ["npm run test:e2e -- a.spec.ts | Select-String passed", PIPED],
  ["npm --prefix d run -s perf:web | tail", PIPED],
  ["echo $(npx playwright test | tail -1)", PIPED],
];

const PREFIXES: [string, (cmd: string) => string | null][] = [
  ["as written", (cmd) => cmd],
  ["git -C", (cmd) => (cmd.startsWith("git ") ? cmd.replace(/^git /, "git -C d ") : null)],
  ["gh --repo", (cmd) => (cmd.startsWith("gh ") ? cmd.replace(/^gh /, "gh --repo o/r ") : null)],
  ["an assignment", (cmd) => `X=1 ${cmd}`],
  ["do", (cmd) => `do ${cmd}`],
  ["a subshell", (cmd) => `(${cmd})`],
  ["bash -c", (cmd) => (cmd.includes("'") ? null : `bash -c '${cmd}'`)],
];

describe("the bash guard blocks what has a correct alternative, however it is spelled", () => {
  for (const [cmd, why] of BLOCKED) {
    for (const [prefix, spell] of PREFIXES) {
      const spelled = spell(cmd);
      if (spelled === null) continue;
      test(`blocks (${prefix}): ${JSON.stringify(spelled)}`, () => {
        assert.match(String(guard(spelled)), why);
      });
    }
  }

  test("a command word the line assigns is read through", () => assert.match(String(guard("a=git; $a add -A")), ADD));

  test("a sourced checkout is blocked when git cannot answer", () => {
    assert.ok(check("git checkout HEAD -- a.ts", { ...repo, isRef: () => true, pathsClean: () => false }));
  });
});

describe("git add -A inside a worktree of its own", () => {
  const top = resolve(tmpdir(), ".worktrees", "agent-7");
  const inTree = (cwd: string, t: string | null = top) => ({ ...repo, top: () => t, cwd: (d?: string) => resolve(cwd, d ?? ".") });
  const at = (cmd: string, cwd = top, t: string | null = top) => check(cmd, inTree(cwd, t));

  test("is allowed on pathspecs below its root", () => {
    for (const cmd of ["git add -A components tests", "git add -A -- scripts app", "git add -u tools", "git add ."]) {
      assert.equal(at(cmd, cmd === "git add ." ? join(top, "components") : top), null, cmd);
    }
  });

  test("is refused bare, on the root itself, escaping it, or after a cd", () => {
    for (const cmd of ["git add -A", "git add -A -- .", "git add -A ../../components", "git add -A :/", "cd .. && git add -A components"]) {
      assert.match(String(at(cmd)), ADD, cmd);
    }
  });

  test("is refused in a checkout that is not a worktree", () => {
    assert.match(String(at("git add -A components", tmpdir(), tmpdir())), ADD);
    assert.match(String(at("git add -A components", top, null)), ADD);
  });

  test("leaves the discard guard where it was", () => {
    const dirty = { ...inTree(top), pathsClean: () => false };
    assert.match(String(check("git add -A components; git checkout -- f", dirty)), DISCARD);
  });
});

// The floor. A guard that blocks everything passes every assertion above and makes the repo
// unusable, so the allowed cases are pinned as hard as the blocked ones.
describe("the bash guard allows correct usage", () => {
  for (const cmd of [
    "git add -- scripts/x.mjs tests/x.test.ts",
    "git add scripts/",
    "git add -p",
    "git add -- .",
    "git -C .worktrees/agent-7 add -- a.ts",
    "git status --short",
    "git commit -q -m 'x'",
    "find components -iname '*rail*'",
    "find . -maxdepth 2 -name package.json",
    "npm run lint",
    "npm run test:tooling",
    "npm install test",
    "npm view test",
    "npm --prefix test run lint",
    "npm run test:e2e -- --grep=foo",
    "npm run test:native -- --testPathPattern=foo",
    "npm run test:native -- tests/native/a.test.tsx",
    "gh pr create --title x",
    "git checkout HEAD -- components/MenuLayout.tsx",
    "git restore --source=HEAD~1 a.ts",
    "git restore --staged a.ts",
    "git checkout -b agent/589-x origin/main",
    "git checkout main",
    "git checkout --track origin/x",
    "git checkout -",
    "git switch agent/1-x",
    "git reset --soft HEAD~1",
    "git clean -nd",
    "git stash list",
    "git show HEAD:a.ts > /tmp/a.ts",
    'D=/tmp/x && git show HEAD:package.json > "$D/package.json"',
    "git show HEAD:clean.ts > clean.ts",
    "git checkout --theirs -- conflicted.ts",
    "git worktree remove .worktrees/w589",
    "git worktree list",
    "git worktree prune",
    "npm run worktrees:remove -- .worktrees/agent-7",
    "ls .worktrees/agent-7",
    "rm -f .worktrees/agent-7/tmp.txt",
    "rm -rf /tmp/scratch",
    "git push -u origin agent/1071-x",
    "git push origin main:agent/1-x",
    "git push",
    "git push origin HEAD",
    "git commit -m @'\nBlocked now:\n\n  git checkout -- <path>\n  git worktree remove --force\n'@",
    "gh pr create --body @\"\nRun `git restore x` and it reverts.\n\"@",
    "cat <<'EOF' > note.md\ngit checkout -- a.ts is what broke it\nEOF",
    "git commit -F - <<'EOF'\nsay why gh pr merge waits\nEOF",
    "gh pr create --body-file - <<'EOF'\ngit add -A and rm -rf .worktrees/x\nEOF",
    "grep -n 'git add -A' docs/agents/RULES.md",
    "grep -rn \"gh pr merge\\|git push origin main\" tools",
    "gh issue comment 5 --body 'never run git checkout -- on that file'",
    "node -e \"const p=/git add -A/; console.log(p)\"",
    "gh issue comment 5 --body 'do not use git add -A here; or rm -rf .worktrees'",
    "echo 'find / is slow' > note.txt",
    "git add -- a.ts 2>&1 | tail -3",
    "npx playwright test --config tests/e2e/playwright.config.ts a.spec.ts --reporter=line",
    "npx playwright test a.spec.ts > e2e.log 2>&1; tail -5 e2e.log",
    "npm run test:e2e -- a.spec.ts || echo red",
    "npx playwright show-report | cat",
    "npm run test:native -- a.test.tsx | tail",
    "git commit -m 'npx playwright test | grep x'",
    "gh workflow run ios.yml --ref agent/1199-device-ci",
    "gh workflow run maestro.yml --ref=agent/1206-device-ci -f force-upload-debug=true",
    "gh -R o/r workflow run ios.yml -r agent/1211-ios-rotate",
    "gh workflow run ios.yml --ref agent/353-ios-offline-game",
    "gh workflow run ios.yml --ref claude/1259-p4-t2-opaque-felt",
    "gh workflow run ios.yml -r claude/1259-p4-t2-opaque-felt",
    "gh workflow run maestro.yml --ref=claude/1259-p4-t2-opaque-felt",
    "MAESTRO_EVIDENCE_READ=1 gh workflow run ios.yml --ref agent/353-x",
    "gh run download 33428373840 -n maestro-debug-ios -D /tmp/art",
    "gh run view 33428373840 --json jobs",
    "gh workflow run ci.yml --ref main",
    "gh workflow run ci.yml --ref agent/353-ios-offline-game",
    "gh workflow view ios.yml",
    "gh api repos/o/r/actions/workflows/ios.yml/runs",
    "gh pr view 994 --json state,mergeStateStatus",
    "gh pr create --base main --head agent/1-x --title t --body-file b.md",
    "gh pr merge 994 --merge --delete-branch",
  ]) {
    test(`allows: ${JSON.stringify(cmd)}`, () => {
      assert.equal(guard(cmd), null, `expected ${cmd} to be allowed`);
    });
  }
});

describe("the tracker's recipes run", () => {
  const real = gitAt(ROOT);
  const DOCS = [".claude/commands/ticket.md", ".claude/commands/triage.md", "docs/agents/issue-tracker.md", "docs/agents/writing-tickets.md", "docs/agents/RULES.md", ".claude/commands/audit.md"];
  const recipes = [...new Set(DOCS.flatMap((d) => [...readFileSync(join(ROOT, d), "utf8").matchAll(/node tools\/agent\/tracker\.mjs [^`\n]*/g)].map((m) => m[0].trim())))];

  test("the docs still give the recipes", () => assert.ok(recipes.length >= 8, recipes.join("\n")));
  for (const cmd of recipes) {
    test(`allows, read from the real file: ${cmd}`, () => assert.equal(check(cmd, real), null));
  }

  test("the hook, fed the payload Claude Code sends, allows a tracker read and refuses a bare add", () => {
    const hook = (command: string) => spawnSync(process.execPath, [SCRIPT], { cwd: ROOT, input: JSON.stringify({ tool_name: "Bash", cwd: ROOT, tool_input: { command } }), encoding: "utf8" });
    for (const cmd of ["node tools/agent/tracker.mjs read 1651", "node tools/agent/tracker.mjs create --title x --body-file b.md --label noticed"]) {
      const result = hook(cmd);
      assert.equal(result.status, 0, `${cmd}: ${result.stderr}`);
    }
    const add = hook("git add -A");
    assert.equal(add.status, 2);
    assert.match(add.stderr, ADD);
  });

  test("with no package installed, the hook still judges a command", () => {
    const dir = mkdtempSync(join(tmpdir(), "guard-no-packages-"));
    try {
      writeFileSync(
        join(dir, "no-packages.mjs"),
        'import { registerHooks } from "node:module";\n' +
          "registerHooks({ resolve: (specifier, context, next) => {\n" +
          '  if (!/^(node:|\\.|\\/|file:|[A-Za-z]:)/.test(specifier)) throw new Error(`no package installed: ${specifier}`);\n' +
          "  return next(specifier, context);\n" +
          "} });\n",
      );
      const hook = (command: string) =>
        spawnSync(process.execPath, ["--import", pathToFileURL(join(dir, "no-packages.mjs")).href, SCRIPT], {
          cwd: dir,
          input: JSON.stringify({ tool_name: "Bash", cwd: dir, tool_input: { command } }),
          encoding: "utf8",
        });
      const reads = hook("git status --short");
      assert.equal(reads.status, 0, reads.stderr);
      const add = hook("git add -A");
      assert.equal(add.status, 2, add.stderr);
      assert.match(add.stderr, ADD);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("a redirect target through a variable", () => {
  const show = "git show HEAD:dirty.ts > $P";
  test("only an assignment in command position is read, never one inside another command's quoted data", () => {
    for (const cmd of [`git commit -m "P=dirty.ts x"; ${show}`, `echo 'P=dirty.ts'; ${show}`, `bash -c 'P=dirty.ts'; ${show}`, `P=dirty.ts bash -c 'echo'; ${show}`]) {
      assert.equal(guard(cmd), null, cmd);
    }
    for (const cmd of [`P=dirty.ts; ${show}`, `P=dirty.ts && ${show}`, `bash -c 'P=dirty.ts; ${show}'`, `P=dirty.ts bash -c '${show}'`]) {
      assert.match(String(guard(cmd)), DISCARD, cmd);
    }
  });
});

describe("a redirect under git -C is judged by the path git sees", () => {
  test("a dirty file named from the shell's cwd is found relative to -C's directory", () => {
    const seen: string[][] = [];
    const spy = { ...repo, pathsClean: (p: string[]) => (seen.push(p), !p.includes("dirty.ts")) };
    const cmd = "git -C .worktrees/agent-5 show HEAD:dirty.ts > .worktrees/agent-5/dirty.ts";
    assert.match(String(check(cmd, spy)), DISCARD);
    assert.deepEqual(seen, [["dirty.ts"]]);
  });
  test("a redirect after a cd is refused with the absolute-path way out", () => {
    assert.match(String(guard("cd sub && git show HEAD:a.ts > a.ts")), /absolute path/);
  });
});

describe("gitAt.unmerged, against a real conflict", () => {
  test("is true only when every path is itself conflicted", () => {
    const dir = mkdtempSync(join(tmpdir(), "guard-unmerged-"));
    const git = (...a: string[]) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...a], { cwd: dir, stdio: "ignore" });
    try {
      git("init", "-q", "-b", "main");
      writeFileSync(join(dir, "c.txt"), "a\n");
      writeFileSync(join(dir, "d.txt"), "a\n");
      git("add", "."); git("commit", "-qm", "base");
      git("checkout", "-qb", "side");
      writeFileSync(join(dir, "c.txt"), "side\n"); git("commit", "-qam", "side");
      git("checkout", "-q", "main");
      writeFileSync(join(dir, "c.txt"), "main\n"); git("commit", "-qam", "main");
      try { git("merge", "side"); } catch { /* the conflict is the point */ }
      writeFileSync(join(dir, "d.txt"), "dirty\n");
      const repo = gitAt(dir);
      assert.equal(repo.unmerged(["c.txt"], null), true);
      assert.equal(repo.unmerged(["./c.txt"], null), true);
      assert.equal(repo.unmerged([".\\c.txt"], null), true);
      assert.equal(repo.unmerged(["."], null), false);
      assert.equal(repo.unmerged(["c.txt", "d.txt"], null), false);
      assert.equal(repo.unmerged([], null), false);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("the entrypoint fails closed on a call it cannot judge", () => {
  test("an evaluation that throws exits 2 and says why", () => {
    const input = JSON.stringify({ tool_input: { command: { toString: 1 } } });
    const result = spawnSync(process.execPath, [SCRIPT], { input, encoding: "utf8" });
    assert.equal(result.status, 2, result.stderr);
    assert.match(result.stderr, /guard-bash: could not judge this call \(.+\); refusing it\./);
  });
});

describe("the entrypoint fails open on a payload it cannot read", () => {
  for (const [what, stdin] of [
    ["text that is not JSON", "not json"],
    ["JSON of the wrong shape", "null"],
  ] as const) {
    test(`${what}: exits 0 and says what could not be checked`, () => {
      const result = spawnSync(process.execPath, [SCRIPT], { input: stdin, encoding: "utf8" });
      assert.equal(result.status, 0, "an unreadable payload must never block a tool call");
      assert.match(
        result.stderr,
        /guard-bash: could not read the tool call on stdin/,
        "a silent allow is the part that makes this self-defeating"
      );
    });
  }
});

describe("a timeout in front of a command does not hide it", () => {
  for (const opts of ["", "-k 5s --preserve-status", "--signal KILL", "--kill-after 5", "--signal=KILL --kill-after=5"]) {
    test(`timeout ${opts}`, () => assert.match(String(guard(`timeout ${opts} 60 git add -A`)), ADD));
  }
});

describe("the hooks the project's settings register", () => {
  type Hook = { command: string; args?: string[]; onFailure?: string; if?: unknown };
  type Entry = { matcher?: string; hooks: Hook[]; if?: unknown };
  const HOOKS = JSON.parse(readFileSync(join(ROOT, ".claude/settings.json"), "utf8")).hooks as Record<string, Entry[]>;
  const all = Object.values(HOOKS).flat().flatMap((e) => e.hooks);
  // Exec form, as Claude Code runs it: the placeholder is substituted as a plain string and no shell sees the command.
  const project = (arg: string) => arg.replaceAll("${CLAUDE_PROJECT_DIR}", ROOT);
  const runAsWritten = (cwd: string, hook: Hook, payload: unknown) =>
    spawnSync(hook.command, (hook.args ?? []).map(project), { cwd, input: JSON.stringify(payload), encoding: "utf8" });

  test("every hook is exec form rooted at the project, so no shell and no cwd decides what runs", () => {
    assert.ok(all.length >= 3, "no hook commands found; the shape of settings.json has changed");
    for (const hook of all) {
      assert.equal(hook.command, "node");
      const [script = ""] = hook.args ?? [];
      assert.ok(script.startsWith("${CLAUDE_PROJECT_DIR}/"), `${script} resolves against the cwd`);
      assert.ok(existsSync(project(script)), script);
    }
  });

  test("the guard covers both shells, blocks when it fails, and is filtered by no `if`", () => {
    const [entry, ...rest] = HOOKS.PreToolUse;
    assert.deepEqual(rest, []);
    assert.deepEqual(entry.matcher?.split("|"), ["Bash", "PowerShell"]);
    assert.equal(entry.if, undefined);
    for (const hook of entry.hooks) assert.deepEqual([hook.onFailure, hook.if], ["block", undefined]);
  });

  for (const cwd of [ROOT, join(ROOT, "tools", "agent")]) {
    test(`run as written from ${cwd === ROOT ? "the root" : "a subdirectory"}, it blocks what it guards and allows an empty payload`, () => {
      const [hook] = HOOKS.PreToolUse[0].hooks;
      const add = runAsWritten(cwd, hook, { cwd: ROOT, tool_input: { command: "git add -A" } });
      assert.equal(add.status, 2, add.stderr);
      assert.match(add.stderr, ADD);
      assert.equal(runAsWritten(cwd, hook, {}).status, 0);
    });
  }
});
