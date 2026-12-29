/**
 * Where a head's CI stands, in a few lines, for a pull request, branch or commit.
 * Exit 0: all green. 1: something failed. 2: unreadable or misused. 3: not answered yet, run it again.
 */
import { writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { CHECK as TEST_VERDICT } from "../tools/ci/verdict-name.mjs";
import { failingTestIds, markFromAnnotations } from "../tools/loop/ciVerdict.ts";
import { firstLine, gh, git, REPO } from "../tools/loop/cli.mjs";
import { ghTracker } from "../tools/loop/tracker.mjs";
import { isInvokedDirectly } from "./lib/entry.mjs";

// An interactive session's Bash call dies at two minutes, not at the loop's BASH_DEFAULT_TIMEOUT_MS.
const BUDGET_MS = 85_000;
const EVERY_MS = 15_000;
const CALL_TIMEOUT_MS = 20_000;
const MAX_LOGS = 5;
const MAX_TESTS = 3;

/** Red whenever another job is, so each is a cause only when no other job failed. */
const SUMMARIES = ["CI gate", TEST_VERDICT];
const OK = ["success", "skipped", "neutral"];

/** A raw job log carries only a timestamp, not the job and step columns `stripLogPrefix` removes. */
export const cleanLog = (/** @type {string} */ raw) =>
  raw
    .replace(/^\uFEFF/, "")
    .replace(/^\d{4}-\d\d-\d\dT[\d:.]+Z ?/gm, "")
    .replace(/\x1b\[[\d;]*m/g, "");

/** The failing tests a cleaned log names, else its own error lines, else what it printed before it died. */
export function failuresIn(/** @type {string} */ log) {
  const ids = [...new Set(failingTestIds(log).map((id) => id.replace(/\s*─+$/, "")))];
  if (ids.length) return ids;
  const lines = log.split("\n").filter((l) => l.trim());
  const isExit = (/** @type {string} */ l) => l.startsWith("##[error]Process completed");
  const errors = lines.filter((l) => l.startsWith("##[error]") && !isExit(l)).map((l) => l.slice("##[error]".length));
  if (errors.length) return errors;
  const exit = lines.findIndex(isExit);
  return exit > 0 ? [lines[exit - 1].trim()] : [];
}

/**
 * @typedef {{id: number, name: string, status: string, conclusion: string|null, title?: string|null}} Check
 * @typedef {{number: number, state: string, draft: boolean, mergeable: boolean|null, merged?: boolean}} Pull
 * @param {{sha: string, pr: Pull|null, checks: Check[], run: {status: string, conclusion: string|null}|null}} head
 *   `run` is ci.yml's newest on this head.
 * @returns {{code: 0|1|3, lines: string[], failed: Check[]}}
 */
export function judge({ sha, pr, checks, run }) {
  /** @type {Map<string, Check>} */
  const newest = new Map();
  for (const c of checks) if (c.id > (newest.get(c.name)?.id ?? 0)) newest.set(c.name, c);
  const latest = [...newest.values()];
  const done = latest.filter((c) => c.status === "completed");
  const failed = done.filter((c) => !OK.includes(c.conclusion ?? ""));
  const running = latest.length - done.length;

  const conflict = pr?.state === "open" && pr.mergeable === false;
  const merge = conflict ? "conflict" : pr?.mergeable ? "mergeable" : "mergeability not computed yet";
  const state = !pr ? "no open PR" : `PR #${pr.number} ${pr.merged ? "merged" : pr.state !== "open" ? pr.state : `${pr.draft ? "draft, " : ""}${merge}`}`;
  const lines = [`${state} | head ${sha.slice(0, 9)} | ${done.length - failed.length} ok, ${failed.length} failed, ${running} running`];

  if (failed.length) return { code: 1, lines, failed };
  if (!run) {
    lines.push(conflict ? "No CI run: GitHub starts none while the PR conflicts with its base." : "No CI run on this head yet: not green.");
    return { code: conflict ? 1 : 3, lines, failed };
  }
  // Jobs that wait on others have no check yet, so every check reported can be green mid-run.
  if (run.status !== "completed" || running) return { code: 3, lines: [...lines, "CI is still going."], failed };
  if (run.conclusion !== "success") return { code: 1, lines: [...lines, `CI concluded ${run.conclusion}.`], failed };
  // Posted after CI gate: a pull request merged on the gate alone is never judged.
  if (pr?.state === "open" && !newest.has(TEST_VERDICT)) return { code: 3, lines: [...lines, `${TEST_VERDICT} has not posted yet.`], failed };
  return { code: 0, lines: [...lines, "CI is green."], failed };
}

const ghTimed = (/** @type {string[]} */ args) => gh(args, { timeout: CALL_TIMEOUT_MS });
const get = (/** @type {string} */ route) => JSON.parse(ghTimed(["api", `repos/${REPO}/${route}`]));
const tracker = ghTracker(ghTimed);

function readHead(/** @type {string} */ target) {
  let pr = /^\d{1,6}$/.test(target) ? get(`pulls/${target}`) : null;
  const sha = pr?.head.sha ?? get(`commits/${encodeURIComponent(target)}`).sha;
  if (!pr) {
    const open = get(`commits/${sha}/pulls`).find((/** @type {any} */ p) => p.state === "open" && p.head.sha === sha);
    // The listing carries no `mergeable`; only the pull request itself does.
    if (open) pr = get(`pulls/${open.number}`);
  }
  const pages = JSON.parse(ghTimed(["api", "--paginate", "--slurp", `repos/${REPO}/commits/${sha}/check-runs?per_page=100`]));
  const checks = pages.flatMap((/** @type {any} */ p) => p.check_runs).map((/** @type {any} */ c) => ({ ...c, title: c.output?.title }));
  return { sha, pr, checks, run: tracker.ciRuns({ commit: sha })[0] ?? null };
}

function describeFailures(/** @type {Check[]} */ failed) {
  const rows = failed.map((c) => ({ ...c, steps: 1, timedOut: false, runnerShutDown: false }));
  markFromAnnotations(rows, tracker);
  const cancelled = rows.filter((r) => r.conclusion === "cancelled" && !r.timedOut);
  let named = rows.filter((r) => !cancelled.includes(r));
  const causes = named.filter((r) => !SUMMARIES.includes(r.name));
  if (causes.length) named = causes;
  const lines = named.slice(0, MAX_LOGS).flatMap((r) => {
    const why = r.timedOut ? " (ran past its timeout)" : r.runnerShutDown ? " (GitHub shut its runner down, not the diff)" : "";
    try {
      const log = cleanLog(ghTimed(["api", `repos/${REPO}/actions/jobs/${r.id}/logs`]));
      const file = path.join(tmpdir(), `murlan-ci-${r.id}.log`);
      writeFileSync(file, log);
      const found = failuresIn(log);
      const more = found.length > MAX_TESTS ? [`  +${found.length - MAX_TESTS} more in the log`] : [];
      return [`FAILED ${r.name}${why}`, ...found.slice(0, MAX_TESTS).map((f) => `  ${f.slice(0, 200)}`), ...more, `  log: ${file}`];
    } catch (err) {
      return [`FAILED ${r.name}${why}: ${r.title ?? "no title"}`, `  no log: ${firstLine(err)}`];
    }
  });
  if (named.length > MAX_LOGS) lines.push(`FAILED too: ${named.slice(MAX_LOGS).map((r) => r.name).join(", ")}`);
  if (cancelled.length) lines.push(`${cancelled.length} cancelled`);
  return lines;
}

function localLine(/** @type {string} */ branch, /** @type {string|null} */ sha) {
  const at = git(process.cwd());
  let stale = "";
  try {
    at(["fetch", "--quiet", "origin", "main"], { timeout: CALL_TIMEOUT_MS });
  } catch {
    stale = " (as last fetched)";
  }
  const [behind, ahead] = at.text(["rev-list", "--left-right", "--count", "origin/main...HEAD"]).split(/\s+/);
  const dirty = at.lines(["status", "--porcelain"]).length;
  const unpushed = sha && at.text(["rev-parse", "HEAD"]) !== sha ? "; local HEAD is not the head read above" : "";
  return `local ${branch || "(detached)"}: ${ahead} ahead, ${behind} behind origin/main${stale}, ${dirty} dirty${unpushed}`;
}

async function main(/** @type {string[]} */ argv) {
  const wait = argv.includes("--wait");
  const rest = argv.filter((a) => a !== "--wait");
  if (rest.length > 1 || rest[0]?.startsWith("-")) {
    console.error("usage: node scripts/ci.mjs [<pr-number>|<branch>|<sha>] [--wait]");
    return 2;
  }
  const branch = git(process.cwd()).text(["branch", "--show-current"]);
  const target = rest[0] ?? (branch || git(process.cwd()).text(["rev-parse", "HEAD"]));
  const end = Date.now() + BUDGET_MS;
  for (;;) {
    let head = null;
    let code = 2;
    /** @type {string[]} */
    let lines;
    try {
      head = readHead(target);
      const verdict = judge(head);
      code = verdict.code;
      lines = [...verdict.lines, ...(verdict.failed.length ? describeFailures(verdict.failed) : [])];
    } catch (err) {
      lines = [`${target}: could not be read: ${firstLine(err)}`];
      if (/HTTP 4(04|22)/.test(lines[0])) lines.push("GitHub does not know it: is it pushed?");
      else if (wait) code = 3;
    }
    if (code === 3 && wait && Date.now() + EVERY_MS < end) {
      await new Promise((r) => setTimeout(r, EVERY_MS));
      continue;
    }
    if (code === 3) lines.push("Run the same command again.");
    const isCurrent = target === branch || head?.pr?.head.ref === branch;
    console.log([...lines, localLine(branch, isCurrent ? (head?.sha ?? null) : null)].join("\n"));
    return code;
  }
}

if (isInvokedDirectly(process.argv[1], import.meta.url)) process.exitCode = await main(process.argv.slice(2));
