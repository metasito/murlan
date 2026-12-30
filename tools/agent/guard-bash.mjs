/**
 * PreToolUse guard for Bash. Reads the tool call on stdin, blocks a command only when a correct
 * alternative always exists, and says what to run instead.
 *
 * Not here: a push to main. The repository's `main` ruleset refuses it server-side, and no account
 * a session pushes as can bypass it (`current_user_can_bypass: never`).
 *
 * Every rule reads the same parsed commands (`commands()`), never the raw text: a rule that matches
 * one spelling is passed by `git -C d add -A`, `X=1 git …`, `do git …` or `bash -c '…'`.
 *
 * Registered for both Bash and PowerShell in .claude/settings.json: the same `git` runs from
 * either, so guarding one shell only moves the mistake to the other.
 *
 * Exit 0 allows. Exit 2 blocks and returns the message on stderr to the agent.
 */
import { readFileSync } from "node:fs";
import { isAbsolute, relative, resolve } from "node:path";
import { isInvokedDirectly } from "../../scripts/lib/entry.mjs";
import { firstLine, git } from "../../scripts/lib/cli.mjs";
import { commands, has, literal, literalAssignments, MOVES, operands, settledAssignments, toNative, withoutQuotedBodies } from "./shell.mjs";

export function gitAt(base) {
  const quietly = (args, dir) => {
    try {
      git(resolve(base, dir ?? "."))(args, { stderr: "ignore", timeout: 15_000 });
      return true;
    } catch {
      return false;
    }
  };
  const answer = (args, dir) => {
    try {
      return git(resolve(base, dir ?? "."))(args, { stderr: "ignore", timeout: 15_000 }).trim();
    } catch {
      return null;
    }
  };
  return {
    isRef: (arg, dir) => quietly(["rev-parse", "--verify", "-q", `${arg}^{commit}`], dir),
    // A git error reads as "not clean", so it blocks.
    pathsClean: (paths, dir) => quietly(["diff", "--quiet", "HEAD", "--", ...paths], dir),
    unmerged: (paths, dir) => {
      const conflicted = new Set((answer(["diff", "--name-only", "--relative", "--diff-filter=U"], dir) ?? "").split("\n").filter(Boolean));
      return paths.length > 0 && paths.every((p) => conflicted.has(p.replaceAll("\\", "/").replace(/^\.\//, "")));
    },
    top: (dir) => answer(["rev-parse", "--show-toplevel"], dir),
    cwd: (dir) => resolve(base, dir ?? "."),
  };
}

/** A linked worktree has an index of its own, so `-A` there can absorb no other session's work. */
function addsInsideOwnWorktree(c, repo) {
  const top = repo.top(c.dir);
  if (!top || !/[\\/]\.worktrees[\\/][^\\/]+$/.test(top)) return false;
  const dash = c.args.indexOf("--");
  const end = dash < 0 ? c.args.length : dash;
  const paths = [...c.args.slice(1, end).filter((a) => !a.startsWith("-")), ...c.args.slice(end + 1)];
  return (
    paths.length > 0 &&
    paths.every((p) => {
      if (p.startsWith(":")) return false;
      const rel = relative(resolve(top), resolve(repo.cwd(c.dir), p));
      return rel !== "" && !rel.startsWith("..") && !isAbsolute(rel);
    })
  );
}

/**
 * `git checkout` discards when an operand is a path rather than a ref. Naming a source before
 * `--` is the documented way back, so it passes once those paths hold nothing uncommitted.
 */
function checkoutDiscards(rest, c, repo) {
  const dash = rest.indexOf("--");
  const before = dash < 0 ? rest : rest.slice(0, dash);
  const paths = dash < 0 ? [] : rest.slice(dash + 1);
  if (has(before, /^(-f|--force|--pathspec-from-file(=.*)?)$/)) return true;
  const named = operands(before, /^(-b|-B|--orphan)$/);
  const branching = has(before, /^(-b|-B|--orphan|-t|--track(=.*)?|--detach|--orphan=.*)$/);
  if (paths.length && has(before, /^--(ours|theirs)$/) && repo.unmerged(paths, c.dir)) return false;
  if (paths.length) return !named.length || !repo.pathsClean(paths, c.dir);
  return !branching && named.some((a) => !repo.isRef(a, c.dir));
}

function restoreDiscards(rest, c, repo) {
  const staged = has(rest, /^(--staged|-S[A-Za-z]*)$/);
  const worktree = has(rest, /^(--worktree|-[A-Za-z]*W[A-Za-z]*)$/);
  if (staged && !worktree) return false;
  const source = has(rest, /^(-s|--source|--source=.*)$/);
  const paths = operands(rest, /^(-s|--source)$/);
  return !source || !paths.length || !repo.pathsClean(paths, c.dir);
}

/** `git show <rev>:<path> > <path>` over a tracked file with uncommitted work: the same discard as a checkout. */
function redirectRestores(c, repo, vars, moved) {
  const blob =
    c.cmd === "git" &&
    (c.args[0] === "show" || (c.args[0] === "cat-file" && has(c.args, /^(blob|-p)$/))) &&
    c.args.find((a) => /^[^-][^:]*:./.test(a));
  if (!blob || !c.out?.length) return false;
  const source = blob.slice(blob.indexOf(":") + 1);
  return c.out.some((raw) => {
    const target = raw.replace(/\$\{?(\w+)\}?/g, (m, v) => c.env[v] ?? vars[v] ?? m);
    if (target.includes("$")) return raw === source;
    if (moved && !isAbsolute(target)) return true;
    const abs = resolve(repo.cwd(null), toNative(target));
    const top = repo.top(c.dir);
    const rel = top && relative(resolve(top), abs);
    if (!rel || rel.startsWith("..") || isAbsolute(rel)) return false;
    const inGit = relative(repo.cwd(c.dir), abs);
    return !repo.unmerged([inGit], c.dir) && !repo.pathsClean([inGit], c.dir);
  });
}

function discards(c, repo) {
  if (c.cmd !== "git") return false;
  const [verb, ...rest] = c.args;
  switch (verb) {
    case "checkout":
      return checkoutDiscards(rest, c, repo);
    case "restore":
      return restoreDiscards(rest, c, repo);
    case "reset":
      return has(rest, /^--hard$/);
    case "clean":
      return has(rest, /^(-[A-Za-z]*f[A-Za-z]*|--force)$/) && !has(rest, /^(-[A-Za-z]*n[A-Za-z]*|--dry-run)$/);
    case "switch":
      return has(rest, /^(--discard-changes|-f|--force)$/);
    case "stash":
      return rest[0] === "drop" || rest[0] === "clear";
    default:
      return false;
  }
}

function deletesWorktree(c) {
  if (!has(c.args, /(^|[\\/])\.worktrees([\\/]|$)/)) return false;
  if (c.cmd === "rm") return has(c.args, /^(-[A-Za-z]*[rR][A-Za-z]*|--recursive)$/);
  if (/^(remove-item|ri|del|erase|rmdir|rd)$/.test(c.cmd)) return has(c.args, /^(-r(e(c(u(r(s(e)?)?)?)?)?)?(:\S*)?|\/s)$/i);
  return false;
}

let playwrightScripts = null;
function runsPlaywrightScript(name) {
  if (playwrightScripts === null) {
    try {
      const { scripts = {} } = JSON.parse(readFileSync(new URL("../../package.json", import.meta.url), "utf8"));
      playwrightScripts = new Set(Object.keys(scripts).filter((k) => /\bplaywright\s+test\b/.test(scripts[k])));
    } catch {
      playwrightScripts = new Set();
    }
  }
  return playwrightScripts.has(name);
}

function runsPlaywright(c) {
  if (c.cmd === "playwright") return c.args[0] === "test";
  const operands = c.args.filter((a) => !a.startsWith("-"));
  if (c.cmd === "npx") return /^(@playwright\/test|playwright)$/.test(operands[0] ?? "") && operands[1] === "test";
  if (c.cmd === "npm") {
    const run = operands.findIndex((a) => a === "run" || a === "run-script");
    return run >= 0 && runsPlaywrightScript(operands[run + 1]);
  }
  return false;
}

// `npm test` and `verify` append their own globs, so a file named after them narrows nothing.
function runsWholeSuite(c) {
  if (c.cmd !== "npm") return false;
  const words = c.args.filter((a, i) => !a.startsWith("-") && !/^(--prefix|--workspace|-C|-w)$/.test(c.args[i - 1] ?? ""));
  const bare = /^(test|t|tst)$/.test(words[0] ?? "");
  if (!bare && !/^(run|run-script)$/.test(words[0] ?? "")) return false;
  const script = bare ? "test" : words[1];
  if (/^(test|verify)$/.test(script ?? "")) return true;
  if (!/^test:(native|e2e)$/.test(script ?? "")) return false;
  return words.length === 2 && !c.args.some((a) => /^(--grep|-g$|-t$|--testNamePattern|--testPathPattern)/.test(a));
}

const RULES = [
  {
    // A bare `.` after `--` is a real pathspec and is left alone.
    test: (c, { repo, moved }) =>
      c.cmd === "git" &&
      c.args[0] === "add" &&
      (has(c.args, /^(-A|--all|-u|--update)$/) || (!c.args.includes("--") && c.args.includes("."))) &&
      (moved || !addsInsideOwnWorktree(c, repo)),
    message:
      "git add -A/./--all/-u is blocked: this checkout is shared, and a bare add stages another " +
      "session's in-flight edits into your commit. Stage by pathspec instead:\n" +
      "  git add -- path/to/file another/file\n" +
      "Inside your own .worktrees/<name>, `git add -A <dir…>` is allowed when every path is " +
      "below its root.\n" +
      "Check what you are about to stage with `git status --short` first.",
  },
  {
    test: (c, { repo, vars, moved }) => discards(c, repo) || redirectRestores(c, repo, vars, moved),
    message:
      "This git command is blocked: checkout of a path, restore, reset --hard, clean -f, " +
      "`git show <rev>:<path> > <path>` (the same restore by redirect), " +
      "switch --discard-changes and stash drop/clear all throw away uncommitted or stashed work — " +
      "including a fix you have not committed yet, or a peer's stash on the shared stack. This " +
      "has cost real work four times.\n" +
      "Undoing a seeded defect? Reverse it with the Edit tool — the same replacement backwards.\n" +
      "Switching branch? `git switch <branch>` refuses rather than discarding.\n" +
      "A redirect after a `cd` cannot be placed: name the target by absolute path, or `git -C <dir>` instead of the `cd`.\n" +
      "Resolving a merge or rebase conflict? `git checkout --ours|--theirs -- <path>` is allowed on a conflicted path.\n" +
      "Really want a file back from a commit? Commit your work first, then name the source:\n" +
      "  git checkout HEAD -- path/to/file\n" +
      "Confirm with `git status --short` and `git diff` afterwards.",
  },
  {
    // A recursive delete of a worktree whose node_modules is a junction deletes through it into the
    // target and exits 0. `worktrees:remove` detaches the link first.
    test: (c) =>
      deletesWorktree(c) ||
      (c.cmd === "git" && c.args[0] === "worktree" && c.args[1] === "remove" && has(c.args, /^(--force|-f+)$/)),
    message:
      "Deleting a worktree by force is blocked: if its node_modules is a junction, " +
      "rm -r, Remove-Item -Recurse and, on Git for Windows before 2.54.0, git worktree remove " +
      "--force delete through the link into the shared install and still exit 0. That is how " +
      "C:\\Users\\roton\\murlan\\node_modules was emptied. From 2.54.0 git spares the install " +
      "but leaves the junction standing in an unregistered directory, for the next rm -r to follow.\n" +
      "Use the script that detaches the link first:\n" +
      "  npm run worktrees:remove -- .worktrees/<name>\n" +
      "Better still, do not create the junction: a worktree nested inside the checkout already " +
      "resolves up to the parent's node_modules on its own.",
  },
  {
    test: (c) => c.cmd === "find" && /^(\/|\/(mnt\/)?[a-z]\/?|[A-Za-z]:[\\/]?)$/.test(c.args[0] ?? ""),
    message:
      "A filesystem-wide `find` is blocked: it takes minutes and finds nothing useful here. " +
      "To locate an installed package, ask Node:\n" +
      '  node -e "console.log(require.resolve(\'<package>\'))"\n' +
      "The install directory is `dirname \"$(git rev-parse --path-format=absolute --git-common-dir)\"`. " +
      "To search the repo, use the Grep tool.",
  },
  {
    test: (c) => c.piped && runsPlaywright(c),
    message:
      "Piping a Playwright run is blocked: a pipeline exits with its last command's code — tail's, " +
      "grep's, Select-String's — not the suite's, so a failing run reads as passed.\n" +
      "For short output, use the line reporter, unpiped:\n" +
      "  npx playwright test --config tests/e2e/playwright.config.ts one.spec.ts --reporter=line\n" +
      "Or send the output to a file outside the repo, then read its `N passed / N failed` line:\n" +
      "  npx playwright test ... > <file> 2>&1; echo \"exit $?\"",
  },
  {
    test: (c) => runsWholeSuite(c),
    message:
      "Running a whole suite by hand is blocked (rule 2): CI runs them on your push, in parallel, with Postgres.\n" +
      "Run one file: `node --test --test-reporter=dot tests/x.test.ts`, `npx jest tests/native/a.test.tsx`, " +
      "or `npx playwright test --config tests/e2e/playwright.config.ts one.spec.ts`.\n" +
      "Before a push: `npm run agent:check`.",
  },
];

export function check(command, repo = gitAt(process.cwd())) {
  const runnable = withoutQuotedBodies(command);
  const settled = settledAssignments(runnable);
  const parsed = commands(runnable, 0, settled);
  const vars = literalAssignments(runnable);
  // The payload's cwd is where the line starts, not where a `cd` in it leaves git.
  const moved = parsed.some((c) => MOVES.test(c.cmd));
  for (const rule of RULES) {
    if (parsed.some((c) => rule.test(c, { repo, moved, vars: c.scope ? literal(c.scope) : vars }))) {
      return rule.message;
    }
  }
  return null;
}

if (isInvokedDirectly(process.argv[1], import.meta.url)) {
  let command = "";
  let cwd = process.cwd();
  try {
    const payload = JSON.parse(readFileSync(0, "utf8") || "{}");
    command = (payload.tool_input ?? payload).command ?? "";
    cwd = payload.cwd ?? cwd;
  } catch (err) {
    // An unreadable payload must never block a tool call, nor pass silently.
    process.stderr.write(`guard-bash: could not read the tool call on stdin (${firstLine(err)}); allowing it.\n`);
    process.exit(0);
  }
  let message;
  try {
    message = check(command, gitAt(cwd));
  } catch (err) {
    process.stderr.write(`guard-bash: could not judge this call (${firstLine(err)}); refusing it.\n`);
    process.exit(2);
  }
  if (message) {
    process.stderr.write(message + "\n");
    process.exit(2);
  }
}
