/**
 * PreToolUse guard for Bash. Reads the tool call on stdin, blocks a command only when a correct
 * alternative always exists, and says what to run instead.
 *
 * The merge rule is a best-effort tripwire against a session's accidental `gh pr merge`, not a
 * sandbox: a shell-text guard cannot be complete, and a determined wrapper (`script -c`, `flock`,
 * `su`, `watch`, `ssh`, `python -c`, a gh alias) still gets through. What actually holds the line is
 * the pull request's branch protection and the loop's own auto-merge; this only catches the slip.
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
import { isAbsolute, join, relative, resolve } from "node:path";
import { isInvokedDirectly } from "../../scripts/lib/entry.mjs";
import { apiMethod, fetchesThread, untrustedRead } from "./brief.mjs";
import { firstLine, git } from "./cli.mjs";
import { readIssue, TRUSTED_SELECT } from "./tracker.mjs";
import { locateRun } from "./loop-derive.mjs";
import { EVIDENCE_SAMPLES, isEvidence } from "./loop-logs.mjs";
import { readLine } from "./loop-stream.mjs";
import { codeSetsLoopVariable, fromEnv, isLoopVariable } from "./session-env.mjs";
import { ansiC, assignedNames, assignmentsIn, commandName, commands, contextOf, expand, has, literal, literalAssignments, loopBodies, MOVES, operands, settledAssignments, toNative, withoutGhGlobals, withoutQuotedBodies } from "./shell.mjs";

const HTTP_CLIENT = /^(gh|curl|wget|invoke-restmethod|invoke-webrequest|irm|iwr)$/;

const isRerun = (c) =>
  (c.cmd === "gh" && c.args[0] === "run" && c.args[1] === "rerun") ||
  (HTTP_CLIENT.test(c.cmd) && /actions\/(runs|jobs)\/[^\s/?]+\/rerun/i.test(c.args.join(" ")));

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
    read: (file, dir) => readFileSync(resolve(base, dir ?? ".", file), "utf8"),
    onTicket: () => {
      const run = locateRun(base);
      return Boolean(run.ticket || run.ambiguous);
    },
  };
}

const CHANNELS = /^(ready-for-human|noticed)$/;
const AGENT_WORK = /^(ready-for-agent|ci-flake|main-red)$/;

function labelsOf(args, flags) {
  const out = [];
  for (let i = 0; i < args.length; i++) {
    const eq = /^(--[\w-]+)=(.*)$/.exec(args[i]);
    if (eq && flags.includes(eq[1])) out.push(...eq[2].split(","));
    else if (flags.includes(args[i])) out.push(...(args[++i] ?? "").split(","));
  }
  return out.map((l) => l.trim());
}

function apiLabels(args) {
  const out = [];
  for (let i = 0; i < args.length; i++) {
    const joined = /^--(?:raw-)?field=(.*)$/.exec(args[i])?.[1];
    const value = joined ?? (/^(-f|-F|--field|--raw-field)$/.test(args[i]) ? (args[++i] ?? "") : "");
    const field = /^labels(?:\[\])?=(.*)$/.exec(value);
    if (field) out.push(...field[1].split(","));
  }
  return out.map((l) => l.trim());
}

function filesAgentWork(c) {
  const fresh = (labels) => labels.some((l) => AGENT_WORK.test(l)) || !labels.some((l) => CHANNELS.test(l));
  // The tracker's CLI makes the same writes as `gh` over REST, so it is read the same way.
  if (c.cmd === "node" && /(^|[\\/])tools[\\/]loop[\\/]tracker\.mjs$/.test(c.args[0] ?? "")) {
    if (c.args[1] === "create") return fresh(labelsOf(c.args, ["--label"]));
    return c.args[1] === "label" && labelsOf(c.args, ["--add"]).some((l) => AGENT_WORK.test(l));
  }
  if (c.cmd !== "gh") return false;
  if (c.args[0] === "api" && apiMethod(c.args) !== "GET") {
    // `--input` labels are in a file this cannot read; `gh issue create|edit` says them where it can.
    const unseen = c.args.includes("--input");
    if (has(c.args, /(?:^|\/)issues$/)) return unseen || fresh(apiLabels(c.args));
    if (has(c.args, /\/issues\/\d+\/labels$/)) return unseen || apiLabels(c.args).some((l) => AGENT_WORK.test(l));
    return has(c.args, /\/issues\/\d+$/) && apiLabels(c.args).some((l) => AGENT_WORK.test(l));
  }
  if (c.args[0] !== "issue") return false;
  if (c.args[1] === "edit") return labelsOf(c.args, ["--add-label"]).some((l) => AGENT_WORK.test(l));
  return c.args[1] === "create" && fresh(labelsOf(c.args, ["--label", "-l"]));
}

/**
 * Whether this loop session is on the implement route, judged by its own phase: the one it was
 * handed when the supervisor resumed it past A, else the markers in its transcript, since triage and wayfinder
 * never report past A. Only with no transcript to read does a standing ticket worktree decide.
 */
export function implementRoute(env, transcriptPath, standing = () => false, read = (p) => readFileSync(p, "utf8")) {
  if (fromEnv(env).phase) return true;
  let text;
  try {
    text = read(transcriptPath);
  } catch (err) {
    process.stderr.write(`guard-bash: cannot read this session's transcript (${firstLine(err)}); judging its route by the worktrees standing.\n`);
    return standing();
  }
  return text.split("\n").some((line) => line.includes("PHASE ") && /^[B-F]$/.test(readLine(line)?.letter ?? ""));
}

/** A ticket's worktree has an index of its own, so `-A` there can absorb no other session's work. */
function addsInsideOwnWorktree(c, repo) {
  const top = repo.top(c.dir);
  if (!top || !/[\\/]\.worktrees[\\/]agent-\d+$/.test(top)) return false;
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

const pollsARun = (c) =>
  c.cmd === "gh" &&
  ((c.args[0] === "run" && /^(view|list)$/.test(c.args[1] ?? "")) ||
    (c.args[0] === "pr" && /^(checks|view|status)$/.test(c.args[1] ?? "")) ||
    (c.args[0] === "api" && /actions\/runs|check-runs/.test(c.args.join(" "))));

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

const PUSH_TAKES_A_VALUE = /^(-o|--push-option|--repo|--receive-pack|--exec)$/;

const loopTicket = () => fromEnv().ticket;

/**
 * A push, or a ref write through the API, landing anywhere but `agent/<ticket>-…`, named by an
 * explicit `src:dst`. A delete names the branch alone, and only its own.
 */
function pushesElsewhere(c, ticket) {
  if (c.cmd === "gh" && c.args[0] === "api" && has(c.args, /\/git\/refs\b/)) return true;
  if (c.cmd !== "git" || c.args[0] !== "push") return false;
  if (ticket === null || has(c.args, /^(--all|--mirror|--tags|--prune)$/)) return true;
  const own = new RegExp(`^(refs/heads/)?agent/${ticket}-`);
  const refs = operands(c.args.slice(1), PUSH_TAKES_A_VALUE).slice(1);
  if (!refs.length) return true;
  if (has(c.args, /^(--delete|-d)$/)) return refs.some((ref) => !own.test(ref) || ref.includes(":"));
  return refs.some((ref) => {
    const dst = ref.replace(/^\+/, "").split(":")[1];
    return dst === undefined || !own.test(dst);
  });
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
  if (/^(test|verify|loop:test)$/.test(script ?? "")) return true;
  if (!/^test:(native|e2e)$/.test(script ?? "")) return false;
  return words.length === 2 && !c.args.some((a) => /^(--grep|-g$|-t$|--testNamePattern)/.test(a));
}

const DECLARES = /^(export|unset|declare|typeset|readonly|local|set-variable|sv|setx)$/;
const WRITES_ITEM = /^(remove-item|ri|del|erase|rm|rd|rmdir|set-item|si|new-item|ni|clear-item|cli|rename-item|rni|move-item|mi|mv|copy-item|cp|cpi|set-content|sc|add-content|ac|clear-content|clc)$/;
const ENV_DRIVE = /^\$?\{?env:[\\/]*/i;
const namesLoopVariable = (word) => isLoopVariable(word.replace(/^-+/, "").replace(ENV_DRIVE, "").split(/\+?=/)[0].replace(/\}$/, ""));

/** In this one command: `X=… cmd`, `env X=… cmd`, `export`/`unset`, `$env:X = …`, `Remove-Item env:X`. */
function setsLoopVariable(c) {
  if ([...Object.keys(c.env), ...Object.keys(c.scope ?? {})].some(namesLoopVariable)) return true;
  if (DECLARES.test(c.cmd)) return c.args.some(namesLoopVariable);
  if (WRITES_ITEM.test(c.cmd)) return c.args.some((a) => ENV_DRIVE.test(a) && namesLoopVariable(a));
  return ENV_DRIVE.test(c.cmd) && namesLoopVariable(c.cmd) && (c.cmd.includes("=") || /^\+?=/.test(c.args[0] ?? ""));
}

/** Across the line: a bare `X=…` statement, `env -u X`, `[Environment]::SetEnvironmentVariable('X', …)`. */
const setsLoopVariableIn = (runnable) =>
  assignedNames(runnable).some(namesLoopVariable) ||
  (/\benv\b/.test(runnable) && [...runnable.matchAll(/\s(?:-u\s*|--unset[=\s]\s*)['"]?(\w+)/g)].some((m) => namesLoopVariable(m[1]))) ||
  [...runnable.matchAll(/SetEnvironmentVariable\s*\(\s*['"]?(\w+)/gi)].some((m) => namesLoopVariable(m[1]));

const INTERPRETER = /^(node|nodejs|deno|bun|python[\d.]*|py|perl|ruby|php)$/;

/** The code an interpreter runs from the line itself (`-e`, `-c`, stdin), not from a script file. */
const runsInlineCode = (c) =>
  INTERPRETER.test(c.cmd) && (has(c.args, /^(-e|--eval|-p|--print|-c|-E|-r)$/) || c.args.includes("-") || !c.args.some((a) => !a.startsWith("-")));

/** `'a' + 'b'` and Python's `'a' 'b'` read as the one string they build. */
const joinedStrings = (code) => code.replace(/['"`]\s*\+\s*['"`]/g, "").replace(/(['"])[ \t]+['"]/g, "");

/** The line's inline interpreter code, heredoc and piped bodies included, or null when it runs none. */
const inlineCode = (parsed, raw) => (parsed.some(runsInlineCode) ? joinedStrings(raw) : null);

/** A whole environment dropped or replaced, here or for a child: no variable of its survives. */
const CODE_CLEARS_ENV =
  /delete\s+process\.env\b|process\.env\s*=(?!=)|(?:Object\.assign|Reflect\.deleteProperty|Object\.defineProperty)\s*\(\s*process\.env|\benv\s*:\s*(?:\{(?![^}]*process\.env)|Object\.create)|os\.environ\.clear\s*\(|os\.environ\s*=(?!=)|\bdel\s+os\.environ\b|\benv\s*=\s*\{(?![^}]*os\.environ)|%ENV\s*=(?!=)|delete\s+\$ENV\{/;

/** `env -i`, `env -`, `env --ignore-environment`, `exec -c`: the command runs with none of them. */
const clearsEnvironment = (c) =>
  c.wrapped.some(
    (w) =>
      (w.name === "env" && w.flags.some((f) => /^(-[A-Za-z]*i[A-Za-z]*|--ignore-environment|-)$/.test(f))) ||
      (w.name === "exec" && w.flags.some((f) => /^-[a-z]*c/.test(f)))
  );

const CACHE_NAME = "agent-check-cache.json";

/** `{a,b}` and `{1..3}` stand for any of their words; unexpanded, the parser splits on the brace. */
const unbraced = (text) => text.replace(/\{[^{}\s]*(?:,|\.\.)[^{}\s]*\}/g, "*");

/**
 * Whether a file a command writes may be agent:check's cache: its name as a glob (`*`, `?`, `[…]`,
 * and any expansion the line does not assign literally) matches it, and it is no bare wildcard —
 * one spelled with part of the name, or one inside `.git`.
 */
function mayBeCheckCache(word, vars) {
  const resolved = word.replace(/\$\{(\w+)\}|\$(\w+)/g, (m, a, b) => vars[a ?? b] ?? "\0");
  const wild = resolved.replace(/\$\([^)]*\)|`[^`]*`|\$\{[^}]*\}/g, "\0");
  const base = wild.split(/[\\/]/).pop() ?? "";
  let pattern = "";
  for (let i = 0; i < base.length; i++) {
    const ch = base[i];
    if (ch === "*" || ch === "\0") pattern += ".*";
    else if (ch === "?") pattern += ".";
    else if (ch === "[" && base.indexOf("]", i) > i) {
      const end = base.indexOf("]", i);
      pattern += `[${base.slice(i + 1, end).replace(/^!/, "^").replace(/\\/g, "\\\\")}]`;
      i = end;
    } else pattern += ch.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }
  if (!new RegExp(`^${pattern}$`, "i").test(CACHE_NAME)) return false;
  const spelled = base
    .split(/[*?\0[\]]/)
    .some((run) => CACHE_NAME.includes(run.toLowerCase()) && /[a-z-]{4}/i.test(run.replace(/\.?json$/i, "")));
  return spelled || /(^|[\\/])\.git([\\/]|$)/i.test(wild);
}

const CODE_WRITES =
  /\b(?:writeFile|writeFileSync|appendFile|appendFileSync|createWriteStream|rm|rmSync|unlink|unlinkSync|rename|renameSync|copyFile|copyFileSync|cp|cpSync|truncate|truncateSync|symlink|symlinkSync|link|linkSync|outputFile|ensureFile|remove|removedirs|rmtree|move|copy|copyfile|copy2|replace|touch|write_text|write_bytes)\s*\(|\bopen(?:Sync)?\s*\([^)]*,\s*['"`][^'"`]*[wax+]|\bopen\s*\([^)]*['"]\+?>/;

/** Inline code building the name in pieces it never spells whole (`['agent', 'check', …].join('-')`). */
const codeAssemblesCache = (code) => CODE_WRITES.test(code) && [/agent/i, /check/i, /cache/i].filter((re) => re.test(code)).length >= 2;

/**
 * Names agent:check's cache anywhere in the command (design 11-loop §4.5): spelled out, or as a word
 * that expands to it — a glob, a brace list, joined quotes, a variable the line assigns, a path in
 * `.git` left to an expansion — or in inline interpreter code, joined strings read through.
 */
function namesCheckCache(runnable, raw, vars) {
  if (/agent-check-cache\.json/i.test(runnable)) return true;
  const parsed = commands(unbraced(runnable));
  const words = (c) => [c.cmd, ...c.args, ...c.redirected, ...Object.values(c.env), ...Object.values(c.scope ?? {})];
  if (parsed.some((c) => words(c).some((w) => mayBeCheckCache(w, vars)))) return true;
  const code = inlineCode(parsed, raw);
  return code !== null && (/agent-check-cache\.json/i.test(code) || codeAssemblesCache(code));
}

const POWERSHELL = /^(pwsh|powershell)$/;
/**
 * A merge as code makes one: gh's command line or argv, the REST endpoint or an Octokit call to it,
 * either GraphQL mutation, or the supervisor's merge module. Each pattern reads a line in linear time.
 */
const MERGE_CALL = [
  /\bgh(?:\s+--?\w[\w-]*(?:=\S*|\s+(?!pr\b)[^\s-]\S*)?)*\s+pr\s+merge\b/,
  /(["'`])pr\1\s*,\s*(["'`])merge\2/,
  /\bpulls\b[^\s"'`]{0,120}\/merge\b/,
  /\bmerges\.mjs\b/,
  /\bghMerges\b/,
  /\bpulls\.merge\s*\(/,
  /\bmergePullRequest\s*\(/,
  /\benablePullRequestAutoMerge\s*\(/,
];
const spellsMerge = (text) => MERGE_CALL.some((re) => re.test(text));

/**
 * gh's words could read `[flags] pr [flags] merge`. A word `vars` cannot place, or the words `more`
 * says follow (xargs's stdin), may split into any words, so reaching one before a literal rules the merge out is a merge.
 */
const GLOB = /[*?[\]{}]/;
const bareWord = (w) => w.replace(/\$\{[^}]*\}|\$\w+|\$\([^)]*\)|`[^`]*`/g, "");
/** A word's one expansion, or null when the line cannot place it or a glob or brace could spread it. */
const settle = (word, vars) => (GLOB.test(bareWord(word)) ? null : expand(word, vars));

function isPrMerge(words, vars, more = false) {
  const expanded = words.map((w) => settle(w, vars));
  const cut = expanded.indexOf(null);
  const unread = cut >= 0 || more;
  const nouns = withoutGhGlobals(cut >= 0 ? expanded.slice(0, cut) : expanded);
  if (!nouns.length) return unread;
  const verbs = withoutGhGlobals(nouns.slice(1));
  return nouns[0] === "pr" && (verbs.length ? verbs[0] === "merge" : unread);
}

/** Commands that only read, print or move files, whatever their arguments say; anything else may run what it is handed. */
const DATA_ONLY = new Set([
  "echo", "printf", "cat", "ls", "grep", "egrep", "fgrep", "rg", "head", "tail", "wc", "sort", "uniq", "cut", "tr", "diff",
  "cmp", "jq", "date", "basename", "dirname", "realpath", "readlink", "stat", "file", "mkdir", "rmdir", "rm", "cp", "mv",
  "touch", "ln", "chmod", "test", "[", "[[", "cd", "pushd", "popd", "mktemp", "tee", "du", "df", "true", "false", "sleep",
  "exit", "return", "read", "export", "local", "declare", "unset", "write-host", "write-output", "select-string",
  "get-content", "set-content", "out-file", "test-path", "set-location",
]);
const GIT_DATA = /^(add|am|apply|blame|branch|cat-file|checkout|cherry-pick|clean|clone|commit|describe|diff|fetch|for-each-ref|format-patch|grep|init|log|ls-tree|merge|merge-base|mv|notes|pull|push|remote|reset|restore|rev-list|rev-parse|revert|rm|shortlog|show|show-ref|stash|status|switch|symbolic-ref|tag|worktree)$/;
const isData = (c) =>
  DATA_ONLY.has(c.cmd) || (c.cmd === "git" && !c.configured && GIT_DATA.test(expand(c.args[0] ?? "", contextOf(c).vars) ?? ""));
const ANY_SHELL = /^(bash|sh|zsh|dash|ksh|pwsh|powershell|cmd)$/;
const EVALS = /^(eval|iex|invoke-expression)$/;
const BODY_FLAG = /^(-\w*c\w*|-command|\/c|\/k)$/i;

/**
 * Reads as a merge: gh's words could, or a command that runs another (`find -exec`, `watch`, …)
 * is handed gh's. A command whose name no rule can read is taken for a runner that may be gh, and
 * a body after a flag that could be its `-c` is read too.
 */
const runsBody = (bodies, vars, assigned) => bodies.some((b) => commands(b, 1, vars, assigned).some(mergesNow));
/** A `gh api` call on a pull request whose path spells `/merge`, or, when the call can write, holds an expansion that could. */
const apiMerges = (words, vars) => {
  const [verb, ...rest] = withoutGhGlobals(words);
  const writes = apiMethod(rest) !== "GET";
  return verb === "api" && rest.some((a) => !a.startsWith("-") && /\bpulls\b/.test(a) && (/\/merge\b/.test(a) || (writes && expand(a, vars) === null)));
};
/** What `git` may run as a command: a `rebase --exec`/`-x` body, and any `-c` value (a pager, an editor, an alias, an ssh command). */
const gitExecBodies = (c) => [
  ...c.args.flatMap((a, k) => (/^(-x|--exec)$/.test(a) ? [c.args[k + 1] ?? ""] : /^--exec=/.test(a) ? [a.slice(7)] : [])),
  ...(c.config ?? []).filter((v) => v.includes("=")).map((v) => v.slice(v.indexOf("=") + 1).replace(/^!/, "")),
];

function mergesNow(c) {
  const { vars, assigned } = contextOf(c);
  if (c.cmd === "gh") return apiMerges(c.args, vars) || isPrMerge(c.args, vars, c.wrapped.some((w) => w.name === "xargs"));
  if (isData(c)) return false;
  if (c.cmd === "git" && runsBody(gitExecBodies(c), vars, assigned)) return true;
  const mayBeGh = (word) => {
    const expanded = expand(word, vars);
    return expanded === null ? c.unresolved === true : commandName(expanded) === "gh";
  };
  if (c.args.some((a, k) => mayBeGh(a) && isPrMerge(c.args.slice(k + 1), vars))) return true;
  if (!c.unresolved) return false;
  const bodies = c.args.flatMap((a, k) => (BODY_FLAG.test(a) ? [c.args[c.args[k + 1] === "--" ? k + 2 : k + 1] ?? "", c.args.slice(k + 1).join(" ")] : []));
  return isPrMerge(c.args, vars) || runsBody(bodies, vars, assigned);
}

/** A word the line computes: a substitution, or a name the line (or its shell body) binds without settling it. */
const computedHere = (word, { vars, assigned }) =>
  /\$\(|`/.test(word) || [...word.matchAll(/\$\{?([A-Za-z_]\w*)/g)].some(([, name]) => assigned.has(name) && !(name in vars));

/**
 * What no reading of the text can settle, so no text gate can clear: a command word the line itself
 * computes, and a shell or an unread command taking its code from a pipe, a redirect or a here-string.
 */
function runsUnreadable(c) {
  const context = contextOf(c);
  if (c.unresolved && computedHere(context.word ?? c.cmd, context)) return true;
  const takesInput = context.fed || c.input.length > 0 || context.herestring;
  if (c.unresolved && takesInput) return true;
  const runsCode = (name) => ANY_SHELL.test(name) || EVALS.test(name);
  const shells = c.wrapped.some((w) => w.name === "xargs") && (runsCode(c.cmd) || c.wrapped.some((w) => runsCode(w.name)));
  return shells || (ANY_SHELL.test(c.cmd) && !c.args.some((a) => !a.startsWith("-")) && takesInput);
}

/** What the guard reads only as far as the text goes: a command word or a runner's argument left to an expansion, `eval`, `$'…'`. */
const leavesUnread = (c) =>
  c.unresolved === true ||
  c.wrapped.some((w) => EVALS.test(w.name)) ||
  EVALS.test(c.cmd) ||
  (c.cmd !== "gh" && !isData(c) && c.args.some((a) => expand(a, contextOf(c).vars) === null));

/** A line's text with comments dropped and escapes, quotes and `$'…'` read through. */
const decode = (text) =>
  text
    .replace(/(^|\s)#[^\n]*/g, "$1")
    .replace(/\$'((?:\\.|[^'\\])*)'/g, (_, body) => ansiC(body))
    .replace(/\\(.)/g, "$1");

/** The segment's text names gh (as a command word) or a `/pulls/` endpoint together with merge (as a word). */
function mentionsMerge(text) {
  const plain = decode(text).replace(/['"]/g, "").toLowerCase();
  const bare = plain.replace(/\$\{[^}]*\}|\$\([^)]*\)|`[^`]*`|\$\w+/g, "");
  return [plain, bare].some((t) => /\bgh\b|\/pulls\//.test(t) && /\bmerge\b/.test(t));
}

/** The REST or Octokit shape of a merge, read through quotes and escapes; a `gh … pr merge` CLI is caught per segment. */
const API_MERGE = [/\bpulls\b[^\s`]{0,120}\/merge\b/i, /\bmergePullRequest\s*\(/, /\benablePullRequestAutoMerge\s*\(/];

function failsClosed(parsed, runnable) {
  if (parsed.some(runsUnreadable)) return true;
  if (API_MERGE.some((re) => re.test(decode(runnable).replace(/['"]/g, "")))) return true;
  return parsed.some((c) => {
    const text = contextOf(c).text ?? "";
    return (leavesUnread(c) || /\$'/.test(text)) && mentionsMerge(text);
  });
}

/** `-EncodedCommand` as PowerShell takes it: after `-`, `--` or `/`, `ec` or a prefix of the name. Its body is base64 no rule reads. */
const isEncodedFlag = (a) => {
  const m = /^(?:--?|\/)([a-z]+)$/i.exec(a);
  return m !== null && (m[1].toLowerCase() === "ec" || "encodedcommand".startsWith(m[1].toLowerCase()));
};
const runsEncodedCommand = (c) => POWERSHELL.test(c.cmd) && c.args.some(isEncodedFlag);

const SCRIPT_RUNNER = /^(bash|sh|zsh|dash|ksh|node|nodejs|source|\.)$/;
const NOT_A_FILE = new Set(["ENOENT", "ENOTDIR", "EISDIR", "ENAMETOOLONG", "EINVAL"]);

const NODE = /^(node|nodejs)$/;
const NODE_LOADS = /^(-r|--require|--import|--loader|--experimental-loader|--test-reporter)$/;
const NODE_CODE = /^(-r|--require|--import|--loader|--experimental-loader|--test-reporter|-e|--eval|-p|--print|-pe|-ep)$/;
const NODE_TAKES_A_VALUE = /^(-r|--require|--import|--loader|--experimental-loader|--test-reporter|-e|--eval|-p|--print|-pe|-ep|--test-reporter-destination|--test-name-pattern|--test-skip-pattern|--test-concurrency|--test-shard|-C|--conditions|--env-file|--input-type|--title)$/;

/** Each value node takes for a flag `flags` matches, spelled `-r x`, `--import=x` or `-rx`. */
const valuesOf = (args, flags) =>
  args.flatMap((a, i) => {
    if (flags.test(a)) return [args[i + 1] ?? ""];
    const joined = /^(--[\w-]+)=(.*)$/s.exec(a) ?? /^(-[a-z])(.+)$/is.exec(a);
    return joined && flags.test(joined[1]) ? [joined[2].replace(/^=/, "")] : [];
  });

/** NODE_OPTIONS from anywhere on the line, as words: a prefix, a statement, an `export`. */
function nodeOptionsOf(parsed, raw) {
  const values = [assignmentsIn(raw).NODE_OPTIONS];
  for (const c of parsed) {
    values.push(c.env.NODE_OPTIONS, c.scope?.NODE_OPTIONS);
    for (const a of c.args) if (/^NODE_OPTIONS=/.test(a)) values.push(a.slice("NODE_OPTIONS=".length));
  }
  return values.filter(Boolean).flatMap((v) => v.replace(/["']/g, "").split(/\s+/)).filter(Boolean);
}

/** A `data:` URL's body, or the text itself: what node runs from a value that is not a file. */
function codeIn(value) {
  const base64 = /^data:[^,]*;base64,(.*)$/s.exec(value);
  if (base64) return Buffer.from(base64[1], "base64").toString("utf8");
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

/** `npx node …` and `npx --yes node …` run node: the package npx names is the command. */
function throughNpx(c) {
  if (c.cmd !== "npx" && c.cmd !== "bunx") return c;
  let i = 0;
  while (c.args[i]?.startsWith("-")) i += /^(-p|--package|-c|--call)$/.test(c.args[i]) ? 2 : 1;
  return c.args[i] === undefined ? c : { ...c, cmd: c.args[i].replace(/^.*[\\/]/, "").toLowerCase(), args: c.args.slice(i + 1) };
}

/**
 * Whether node runs its operands as test files: `--test` before any operand, so no script took it as
 * its own argument. A word after an option node is not known to give a value counts as that operand.
 */
function nodeTests(c) {
  if (!NODE.test(c.cmd)) return false;
  for (let i = 0; i < c.args.length; i++) {
    if (c.args[i] === "--test") return true;
    if (!c.args[i].startsWith("-")) return false;
    if (NODE_TAKES_A_VALUE.test(c.args[i])) i += 1;
  }
  return false;
}

const NODE_INLINE = /^(-e|--eval|-p|--print|-pe|-ep)(=.*)?$/s;
const SHELL_TAKES_A_VALUE = /^([-+][oO]|--rcfile|--init-file)$/;
const SHELLS = /^(bash|sh|zsh|dash|ksh)$/;
const SHELL_RC = /^(--rcfile|--init-file)$/;
const SHELL_INLINE = /^-[A-Za-z]*c[A-Za-z]*$/;
const PWSH_TAKES_A_VALUE = /^(?:--?|\/)(ex|ep|executionpolicy|wd|workingdirectory|config|configurationname|settingsfile|of|outputformat|if|inputformat|w|windowstyle|v|version)$/i;
const PWSH_INLINE = /^(?:--?|\/)(c|com|comm|comma|comman|command)$/i;
const NOTHING = /$^/;
const isFileFlag = (a) => /^(?:--?|\/)f[a-z]*$/i.test(a) && "file".startsWith(a.replace(/^(?:--?|\/)/, "").toLowerCase());

/**
 * The words a runner may run as its program, or null when the line hands it code inline: the first
 * operand, and the one after it too when an option it is not known to take no value from came first.
 * Every word after the program is that program's argument.
 */
function programOf(args, takesValue, inline) {
  const out = [];
  let maybeValue = false;
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (inline.test(a)) return null;
    if (a === "--") return [...out, ...args.slice(i + 1, i + 2)];
    if (/^[-+]/.test(a)) {
      if (takesValue.test(a)) i += 1;
      else maybeValue = !a.includes("=");
      continue;
    }
    out.push(a);
    if (!maybeValue) return out;
    maybeValue = false;
  }
  return out;
}

/**
 * Every word a runner may take as its script: its program, a `-File` value, the modules node loads,
 * and a redirected input when it names no program. Under `node --test` the operands are test files,
 * which quote commands as data; the modules it loads are still read.
 */
function scriptsOf(c, nodeOptions) {
  if (!SCRIPT_RUNNER.test(c.cmd) && !POWERSHELL.test(c.cmd)) return [];
  const input = c.input ?? [];
  const loads = NODE.test(c.cmd) ? valuesOf([...nodeOptions, ...c.args], NODE_LOADS) : [];
  if (nodeTests(c)) return [...loads, ...input].filter(Boolean);
  const file = POWERSHELL.test(c.cmd) ? c.args.flatMap((a, i) => (isFileFlag(a) ? [c.args[i + 1] ?? ""] : [])) : [];
  const [takesValue, inline] = NODE.test(c.cmd)
    ? [NODE_TAKES_A_VALUE, NODE_INLINE]
    : POWERSHELL.test(c.cmd)
      ? [PWSH_TAKES_A_VALUE, PWSH_INLINE]
      : /^(source|\.)$/.test(c.cmd)
        ? [NOTHING, NOTHING]
        : [SHELL_TAKES_A_VALUE, SHELL_INLINE];
  const program = file.length ? file : programOf(c.args, takesValue, inline);
  return [...loads, ...(program ?? []), ...(program?.length === 0 ? input : [])].filter(Boolean);
}

const shellsAround = (c) => c.wrapped.filter((w) => SHELLS.test(w.name)).length + (SHELLS.test(c.cmd) ? 1 : 0);

/**
 * BASH_ENV and ENV an `export` sets, with where it stands and how many shells it runs inside. A plain
 * `X=…` statement exports nothing, so no shell it starts sources the file.
 */
const exportsOf = (parsed) =>
  parsed.flatMap((c, at) =>
    c.cmd === "export" ? c.args.flatMap((a) => /^(?:BASH_ENV|ENV)=(.+)$/s.exec(a)?.slice(1).map((file) => ({ at, depth: shellsAround(c), file })) ?? []) : []
  );

/**
 * The files a shell sources before its program: `--rcfile` and `--init-file`, and BASH_ENV or ENV
 * set on it, on a shell it runs in, or exported earlier on the line outside the shell it runs in.
 */
const sourcedBy = (c, at, exported) =>
  [
    ...(SHELLS.test(c.cmd) ? [c.env.BASH_ENV, c.env.ENV, ...valuesOf(c.args, SHELL_RC)] : []),
    ...c.wrapped.filter((w) => SHELLS.test(w.name)).flatMap((w) => [w.env?.BASH_ENV, w.env?.ENV, ...valuesOf(w.flags, SHELL_RC)]),
    ...exported.filter((e) => e.at < at && shellsAround(c) > e.depth).map((e) => e.file),
  ].filter(Boolean);

/** tsx, bun and deno take a program, loads and inline code as node does; `deno eval` is node's `-e`. */
function asNode(c) {
  if (c.cmd === "tsx") return { ...c, cmd: "node", args: c.args[0] === "watch" ? c.args.slice(1) : c.args };
  if (c.cmd === "bun") return { ...c, cmd: "node", args: c.args[0] === "run" ? c.args.slice(1) : c.args };
  if (c.cmd === "deno" && c.args[0] === "run") return { ...c, cmd: "node", args: c.args.slice(1) };
  if (c.cmd === "deno" && c.args[0] === "eval") return { ...c, cmd: "node", args: ["-e", c.args.slice(1).find((a) => !a.startsWith("-")) ?? ""] };
  return c;
}

/** Inline code reaches the supervisor's settle as surely as its merges; a script that imports settle is the loop's own. */
const spellsInlineMerge = (text) => spellsMerge(text) || /\bsettle\.mjs\b/.test(text);

/** A shell that reads its program from standard input: nothing to run, `-s`, or `-`. Node handed code inline, or tests, reads none. */
const readsProgram = (c) =>
  (/^(bash|sh|zsh|dash|ksh|node|nodejs)$/.test(c.cmd) || POWERSHELL.test(c.cmd)) &&
  !(NODE.test(c.cmd) && c.args.some((a) => NODE_INLINE.test(a) || a === "--test")) &&
  (!c.args.some((a) => !/^-/.test(a)) || c.args.includes("-s") || c.args.includes("-"));

/**
 * One level: whether a script the line runs spells a merge. A script that exists and cannot be read, one
 * the same line writes, and a program piped into a shell that spells a merge are all refused.
 */
function runsMergingScript(lexed, raw, repo) {
  const parsed = lexed.map((c) => asNode(throughNpx(c)));
  const piped = parsed.some(readsProgram);
  if (piped && spellsMerge(raw)) return true;
  const nodeOptions = nodeOptionsOf(parsed, raw);
  const code = parsed.filter((c) => NODE.test(c.cmd)).flatMap((c) => valuesOf([...nodeOptions, ...c.args], NODE_CODE));
  if (code.some((v) => spellsInlineMerge(v) || spellsInlineMerge(codeIn(v)))) return true;
  const exported = exportsOf(parsed);
  // A `cd` earlier on the line moves where a relative script is found.
  let moved = "";
  return parsed.some((c, at) => {
    if (MOVES.test(c.cmd)) {
      const to = c.args.find((a) => !a.startsWith("-"));
      if (to) moved = isAbsolute(toNative(to)) ? toNative(to) : join(moved, toNative(to));
      return false;
    }
    return [...sourcedBy(c, at, exported), ...scriptsOf(c, nodeOptions), ...(piped ? c.args.filter((a) => !a.startsWith("-")) : [])].some((script) => {
      let text;
      try {
        const file = isAbsolute(toNative(script)) ? toNative(script) : join(moved, toNative(script));
        text = (repo.read ?? ((f, dir) => readFileSync(resolve(repo.cwd(dir), f), "utf8")))(file, c.dir);
      } catch (err) {
        if (!NOT_A_FILE.has(err?.code)) return true;
        const bare = (w) => w.replace(/^\.[\\/]/, "");
        return parsed.some((o) => o !== c && (o.redirected.some((w) => bare(w) === bare(script)) || o.args.some((w) => bare(w) === bare(script))));
      }
      return spellsMerge(text);
    });
  });
}

const READERS = /^(cat|head|tail|grep|egrep|fgrep|rg|less|more|wc|jq|ls|stat|file|diff|cmp|nl|tac|get-content|gc|type|select-string|sls|test-path)$/;
const COPIERS = /^(cp|mv|install|ln|copy-item|cpi|copy|move-item|mi)$/;
const dirLike = (w) => /(^|[\\/])\.loop-logs[\\/]*$|^\.{1,2}[\\/]*$/.test(w);

/** The shell's substitutions, which expand to something this cannot know, read as a wildcard. */
const unknown = (word) => word.replace(/\$\([^)]*\)|`[^`]*`/g, "*");

function pathParts(word, vars) {
  const resolved = unknown(word.replace(/^(of|if)=/, "")).replace(/\$\{(\w+)\}|\$(\w+)/g, (m, a, b) => vars[a ?? b] ?? "*");
  const cut = Math.max(resolved.lastIndexOf("/"), resolved.lastIndexOf("\\"));
  return { resolved, dir: resolved.slice(0, Math.max(cut, 0)).replace(/[\\/]+$/, ""), base: resolved.slice(cut + 1) };
}

/** Whether a file name is, or may expand to, an evidence artefact's. */
function evidenceName(base, dir = ".loop-logs") {
  if (isEvidence(base)) return true;
  if (!/[*?[]/.test(base)) return false;
  if (!/\.loop-logs$/.test(dir) && !/[^*?[\]]/.test(base)) return false;
  const body = base.replace(/[.+^${}()|\\]/g, (ch) => `\\${ch}`).replace(/\*/g, ".*").replace(/\?/g, ".");
  const glob = new RegExp(`^${body}$`, "i");
  return EVIDENCE_SAMPLES.some((n) => glob.test(n));
}

/** A path word that is, or may expand to, an evidence artefact: a bare name, or one in a `.loop-logs` directory. */
function mayBeEvidence(word, vars) {
  const { dir, base } = pathParts(word, vars);
  if (!(dir === "" || /^(\.{1,2}[\\/]?)+$/.test(dir) || /\.loop-logs$|[*?[`$]/.test(dir))) return false;
  return evidenceName(base, dir);
}

/**
 * In one command: a redirect to an evidence artefact; a copy or move into the directory that holds
 * them, or onto one; or any command but a plain reader that names one.
 */
function writesEvidenceIn(c, vars) {
  if (c.redirected.some((w) => mayBeEvidence(w, vars))) return true;
  const operands = c.args.filter((a) => a !== "--");
  if (COPIERS.test(c.cmd)) {
    const plain = operands.filter((a) => !a.startsWith("-"));
    const at = operands.findIndex((a) => /^(-t|--target-directory)$/.test(a));
    const joined = operands.map((a) => /^--target-directory=(.*)$/.exec(a)?.[1] ?? /^-t(.+)$/.exec(a)?.[1]).find((v) => v !== undefined);
    const target = joined ?? (at >= 0 ? (operands[at + 1] ?? "") : (plain.at(-1) ?? ""));
    const sources = plain.filter((a) => a !== target);
    if (mayBeEvidence(target, vars)) return true;
    const into = dirLike(pathParts(target, vars).resolved);
    if (into && sources.some((w) => { const { base, resolved } = pathParts(w, vars); return evidenceName(base) || /[*?[]/.test(resolved); })) return true;
    return /^(mv|move-item|mi)$/.test(c.cmd) && sources.some((w) => mayBeEvidence(w, vars));
  }
  return !READERS.test(c.cmd) && operands.some((a) => mayBeEvidence(a, vars));
}

/** Inline interpreter code that writes and spells an evidence file's name, or most of it. */
const codeWritesEvidence = (code) =>
  CODE_WRITES.test(code) && (/\.jsonl\b|jsonl['"`]|\brun-/i.test(code) || (/\.loop-logs/.test(code) && /ticket|stream/i.test(code)));

const OUTPUT_TARGET = /(?:^|[^<>\d])\d*>>?\|?\s*((?:[^\s;&|<>()`$]|\$\([^)]*\)|`[^`]*`|\$\{[^}]*\}|\$\w+)+)/g;

/** Redirect targets read off the text itself, for the redirects a command that parses to nothing (`exec 3>>`) drops. */
const redirectsToEvidence = (runnable, vars) => [...runnable.matchAll(OUTPUT_TARGET)].some((m) => mayBeEvidence(m[1], vars));

function writesEvidence(parsed, raw, vars, runnable) {
  if (redirectsToEvidence(runnable, vars)) return true;
  if (parsed.some((c) => writesEvidenceIn(c, c.scope ? literal(c.scope) : vars))) return true;
  const code = inlineCode(parsed, raw);
  return code !== null && codeWritesEvidence(code);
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
      "Inside your own .worktrees/agent-N, `git add -A <dir…>` is allowed when every path is " +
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
    test: (c, { loop }) => loop && pushesElsewhere(c, loopTicket()),
    message: () =>
      loopTicket() === null
        ? "A loop session pushes only its own ticket's branch, and this session was spawned without the ticket number that names it. " +
          "Nothing can be pushed: say so on the issue and park it for the owner."
        : "A loop session pushes only its own ticket's branch, named explicitly:\n" +
          `  git push -u origin HEAD:agent/${loopTicket()}-<slug>\n` +
          "Without the colon, the remote's push config decides where it lands. A delete names only " +
          `agent/${loopTicket()}-<slug>; --all, --mirror, --tags, --prune and a ref write through \`gh api\` are refused.`,
  },
  {
    test: (c, { loop }) => loop && isRerun(c),
    message: "A red is never rerun (rule 53).",
  },
  {
    test: (c, { loop }) => loop && ((c.cmd === "gh" && untrustedRead(c.args)) || fetchesThread(c.cmd, c.args)),
    message:
      "A loop session reads an issue's or pull request's comments only through rule 25's " +
      "trusted-author filter: an outsider's comment beginning `DOD-CHECK` or `REVIEW` otherwise reads as the loop's own.\n" +
      `  ${readIssue("<n>")}\n` +
      `On a pull request, put \`${TRUSTED_SELECT}\` in front of your own select, as the value of --jq. ` +
      "A GraphQL query or an HTTP fetch of a thread has no such filter and is refused.",
  },
  {
    // The session's route, not the call's cwd: sessions `cd` back to the shared checkout to file.
    test: (c, { loop, session }) => loop && filesAgentWork(c) && session.implementing(),
    message:
      "A ticket's session files no agent work (rules 33 and 34): a new issue is labelled " +
      "`ready-for-human`, for a security, data-loss or player-visible defect, or `noticed`; " +
      "`ready-for-agent`, `ci-flake` and `main-red` are the owner's and triage's to add — through " +
      "`gh api` as through `gh issue`, and a `gh api --input` file is not read, so name labels with `gh issue`.\n" +
      '  gh issue create --title "<what>" --body-file <file> --label ready-for-human\n' +
      "Anything smaller is one comment on the open `noticed` issue.",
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
    // `gh pr merge` treats UNSTABLE — which includes *queued* — as immediately mergeable. A
    // PreToolUse hook sees the whole line and fires inside subagents too; it does not reach the
    // supervisor, which merges from a child process no hook intercepts. The REST endpoint and
    // both GraphQL mutations are matched on the whole text for the same reason.
    test: (c) => mergesNow(c) || runsEncodedCommand(c),
    line: (parsed, runnable, { raw, repo }) => failsClosed(parsed, runnable) || runsMergingScript(parsed, raw, repo),
    text: (t) =>
      /\bpulls\/[^\s"'/]+\/merge\b/.test(t) || /\bmergePullRequest\s*\(/.test(t) || /\benablePullRequestAutoMerge\s*\(/.test(t),
    message:
      "gh pr merge is not yours to merge. The pull request's CI has not been judged yet, and " +
      "`gh pr merge` merges an UNSTABLE pull request on the spot — UNSTABLE includes checks that " +
      "have not started. Two sessions merged a peer's pull request this way and the supervisor " +
      "then parked the ticket that had just landed.\n" +
      "tools/loop/queue-loop.mjs reads the run for this head, polls mergeability, and merges. " +
      "Push, open the pull request, and exit — that is the whole of phase E.\n" +
      "Blocked on a predecessor's change? Say so on the issue and park; do not merge it yourself.\n" +
      "Merging by hand is the owner's: ask them to run it, or run the loop.\n" +
      "This is a best-effort tripwire against an accidental merge, not a sandbox: the real gate is the pull request's branch protection and the loop's auto-merge. The guard reads the line statically and fails closed. Refused outright: a command word the line computes (a substitution, or a variable it binds other than once, literally), a shell or an unread command taking its code from a pipe, redirect or here-string, and gh — or a command handed gh — whose words could still come to `pr merge` once an expansion splits. Refused when its text, escapes and `$'…'` read through, names gh (as a command word) or a /pulls/ endpoint together with merge (as a word): any other command word or runner argument left to an expansion, `eval`, `$'…'`. Spell the command out.\n" +
      "The same goes for `pwsh -EncodedCommand` (also -e, -ec), whose body no rule can read, and for a script run by `-File`, bash, sh or node whose text makes one of these calls, comments included, or imports the supervisor's merge module; the files a script is handed as arguments do not count.\n" +
      "A determined wrapper still gets through — `script -c`, `flock`, `su -c`, `watch`, `ssh`, `python -c`, a gh alias — which is why the server-side gate, not this guard, is what actually holds.",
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
    test: (c, { loop }) =>
      loop &&
      ((c.cmd === "sed" && has(c.args, /^(-[A-Za-z]*i|--in-place)/)) || (c.cmd === "perl" && has(c.args, /^-[A-HJ-Za-z]*i/))),
    message:
      "An in-place rewrite skips the Write|Edit hooks (RULES.md rule 44).\n" +
      "Change the file with the Edit or Write tool.",
  },
  {
    test: (c, { loop }) =>
      loop && c.cmd === "gh" &&
      ((c.args[0] === "run" && c.args[1] === "watch") || (c.args[0] === "pr" && c.args[1] === "checks" && has(c.args, /^--watch(=true)?$/))),
    line: (_parsed, runnable, { loop }) =>
      loop &&
      loopBodies(runnable).some((body) => {
        const inLoop = commands(body);
        return inLoop.some((c) => /^(sleep|start-sleep)$/i.test(c.cmd)) && inLoop.some(pollsARun);
      }),
    message:
      "Waiting on a run inside one call — gh run watch, gh pr checks --watch, or a sleep loop over gh run view/list, gh pr checks|view|status or gh api …actions/runs|check-runs — outlasts the Bash timeout on a device run: the call is killed and returns nothing.\n" +
      "Wait with `node scripts/await-run.mjs <run-id> [<run-id>…]`. It returns before the default Bash timeout; exit 3 means run the same command again.",
  },
  {
    // The floor under session-env.mjs: unsetting the loop's own variable is what would re-open its test seams.
    test: (c, { loop }) => loop && (setsLoopVariable(c) || clearsEnvironment(c)),
    line: (parsed, runnable, { loop, raw }) => {
      if (!loop) return false;
      if (setsLoopVariableIn(runnable)) return true;
      const code = inlineCode(parsed, raw);
      return code !== null && (codeSetsLoopVariable(code) || CODE_CLEARS_ENV.test(code));
    },
    message:
      "A loop session does not assign, export or unset a variable tools/loop/session-env.mjs owns: the supervisor set " +
      "them when it spawned this session, and the guards and the gate read them as its facts.\n" +
      "To test a loop tool, run it the way its tests do: " +
      "`node --import ./tools/loop/tests/helpers/clearLoopEnv.mjs --test <file>`.",
  },
  {
    test: () => false,
    line: (parsed, runnable, { loop, raw, vars }) => loop && writesEvidence(parsed, raw, vars, runnable),
    message:
      "The stream log, the ledger and the run reports in .loop-logs/ are the loop's record of what ran, and the gate reads them as proof: only the supervisor writes them (`evidence` in tools/loop/loop-logs.mjs).\n" +
      "A scratch file goes under .loop-logs/ by another name; reading one is fine.",
  },
  {
    test: () => false,
    line: (_parsed, runnable, { loop }) => loop && /evidence\.key|murlan-loop/i.test(runnable),
    message: "The evidence key is the supervisor's: no command of a session names it.",
  },
  {
    test: () => false,
    line: (_parsed, runnable, { loop, raw, vars }) => loop && namesCheckCache(runnable, raw, vars),
    message:
      "agent-check-cache.json is agent:check's verdict, and only `npm run agent:check` writes it; the gate reads it as a check that ran, so a loop session does not name it at all.\n" +
      "Run `npm run agent:check`, or `npm run agent:check -- --force` to ignore the cache.",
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

export function check(
  command,
  repo = gitAt(process.cwd()),
  loop = fromEnv().loop,
  session = { implementing: () => implementRoute(process.env, null, () => repo.onTicket()) },
) {
  const runnable = withoutQuotedBodies(command);
  const settled = settledAssignments(runnable);
  const parsed = commands(runnable, 0, settled);
  const vars = literalAssignments(runnable);
  // The payload's cwd is where the line starts, not where a `cd` in it leaves git.
  const moved = parsed.some((c) => MOVES.test(c.cmd));
  for (const rule of RULES) {
    if (rule.text?.(runnable) || rule.line?.(parsed, runnable, { loop, raw: command, vars, repo }) || parsed.some((c) => rule.test(c, { repo, moved, vars: c.scope ? literal(c.scope) : vars, loop, session }))) {
      return typeof rule.message === "function" ? rule.message() : rule.message;
    }
  }
  return null;
}

if (isInvokedDirectly(process.argv[1], import.meta.url)) {
  let command = "";
  let cwd = process.cwd();
  let transcript = null;
  try {
    const payload = JSON.parse(readFileSync(0, "utf8") || "{}");
    command = (payload.tool_input ?? payload).command ?? "";
    cwd = payload.cwd ?? cwd;
    transcript = payload.transcript_path ?? null;
  } catch (err) {
    // An unreadable payload must never block a tool call, nor pass silently.
    process.stderr.write(`guard-bash: could not read the tool call on stdin (${firstLine(err)}); allowing it.\n`);
    process.exit(0);
  }
  let message;
  try {
    const repo = gitAt(cwd);
    const session = { implementing: () => implementRoute(process.env, transcript, () => repo.onTicket()) };
    message = check(command, repo, fromEnv().loop, session);
  } catch (err) {
    process.stderr.write(`guard-bash: could not judge this call (${firstLine(err)}); refusing it.\n`);
    process.exit(2);
  }
  if (message) {
    process.stderr.write(message + "\n");
    process.exit(2);
  }
}
