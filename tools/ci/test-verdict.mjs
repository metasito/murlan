/**
 * RULES.md 53's verdict, over what the runners themselves reported: the files
 * tools/suites/results-writer.mjs collects in every test job, run by ci.yml's CI gate.
 */
import { execFileSync } from "node:child_process";
import { appendFileSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { isInvokedDirectly } from "../../scripts/lib/entry.mjs";
import { prSpec } from "../../tests/e2e/tiers.mjs";
import { matcher } from "./codeowners.mjs";
import { pullRequestSpecs } from "./pullRequestSpecs.mjs";
import { JOBS, partsOf, scopeOf } from "./scopeOf.mjs";

export const LEDGER = "tools/ci/quarantine.json";
export const LABEL = "ci-flake";
export const ARTIFACT_PREFIX = "test-results-";
export const QUARANTINE_CAP = 5;
export const QUARANTINE_DAYS = 14;
/** One second try tells a flake from a break; more would hide how often it fails. */
export const RETRIES = 1;
const DAY = 86_400_000;
/** Storage answers a burst of downloads with `503 Egress is over the account limit` (run 37784854605). */
const RETRY_WAITS_S = [5, 10, 20];

/** The jobs CI gate needs that run no test suite; any other need is a test job, judged or red. */
export const NON_TEST_JOBS = ["scope", "secrets", "lint", "browser-report", "build"];

/**
 * Every suite a pull request's run executes, the jobs that run it and the files it must have heard
 * pass; when each job runs is tools/ci/scopeOf.mjs's table. A floor is the fewest files the listing
 * may hold: a listing that shrinks past it is a suite moved out of sight, not a smaller suite.
 * @typedef {ReturnType<typeof scopeOf>} Scope
 * @type {{ name: string, jobs: string[], runner: "node" | "jest" | "playwright", lists: (file: string) => boolean, floor: number }[]}
 */
export const SUITES = [
  { name: "npm test", jobs: ["verify"], runner: "node", lists: (f) => /^tests\/.+\.test\.ts$/.test(f), floor: 400 },
  { name: "npm run test:native", jobs: ["native"], runner: "jest", lists: (f) => /^tests\/native\/.+\.test\.tsx$/.test(f), floor: 200 },
  { name: "npm run test:e2e", jobs: ["browser"], runner: "playwright", lists: (f) => f.startsWith("tests/e2e/") && prSpec(f.slice("tests/e2e/".length)), floor: 80 },
];

/** `test-results-<job>-<shard>-<attempt>`, ci.yml's upload name. */
const NAME = /^test-results-(.+)-(\d+)-(\d+)$/;

/**
 * The runners' configs. With every file they name as a reporter, globalSetup or globalTeardown,
 * every file a judged suite's script names, and every file those import, they are the wiring: what
 * runs in the runner's own process and turns a run into the records this verdict reads. Every test
 * job runs the head's copy, so a head can make it report a pass for anything: a change to it is
 * named on every run in a notice, for whoever reviews the change, and reds nothing.
 */
export const CONFIGS = Object.freeze(["jest.config.js", "tests/e2e/playwright*.config.ts"]);
/** The workflow that runs the suites and uploads their records: wiring, read for no references. */
export const WORKFLOWS = Object.freeze([".github/workflows/ci.yml"]);
const PACKAGE = "package.json";
const configs = CONFIGS.map(matcher);
const runsTests = (/** @type {string} */ name, /** @type {string} */ command) => /^test(:|$)/.test(name) || /reporter|jest|playwright|nodeTest/.test(command);
const HOOK = /\b(reporters?|globalSetup|globalTeardown|testEnvironment|setupFiles(AfterEnv)?|moduleNameMapper|resolver|(test)?[rR]unner|testSequencer|transform|snapshotResolver)\s*:/g;
const SOURCE = /\.(m?js|cjs|tsx?)$/;

/** The expression after `at` up to the `,` or closing bracket that ends it. */
function valueAt(/** @type {string} */ text, /** @type {number} */ at) {
  let depth = 0;
  for (let i = at; i < text.length; i++) {
    const c = /** @type {string} */ (text[i]);
    if (c === '"' || c === "'" || c === "`") {
      for (i++; i < text.length && text[i] !== c; i++) if (text[i] === "\\") i++;
    } else if ("([{".includes(c)) depth++;
    else if (")]}".includes(c)) {
      if (depth-- === 0) return text.slice(at, i);
    } else if (c === "," && depth === 0) return text.slice(at, i);
  }
  return text.slice(at);
}
const literals = (/** @type {string} */ text) => [...text.matchAll(/(["'`])((?:\\.|(?!\1).)*)\1/g)].map((m) => /** @type {string} */ (m[2]));
const imports = (/** @type {string} */ text) => [...text.matchAll(/(?:\bfrom\s*|\bimport\s*\(?\s*|\brequire\s*\(\s*)(["'])(\.{1,2}\/[^"']+)\1/g)].map((m) => /** @type {string} */ (m[2]));

/**
 * The wiring of the tree `listing`, read through `textOf`.
 * @param {string[]} listing
 * @param {(file: string) => string | null} textOf
 * @param {Record<string, string>} scripts package.json's
 * @param {typeof SUITES} [suites]
 */
export function wiringOf(listing, textOf, scripts, suites = SUITES) {
  const tracked = new Set(listing);
  const resolved = (/** @type {string} */ from, /** @type {string} */ ref) => {
    const rel = ref.replace(/^(\$\{[^}]*\}\/|<rootDir>\/?)/, "");
    const bases = rel === ref ? [path.posix.join(from, ref), path.posix.normalize(ref)] : [path.posix.normalize(rel)];
    return bases.flatMap((b) => ["", ".ts", ".tsx", ".mjs", ".js"].map((x) => b + x)).find((f) => tracked.has(f));
  };
  const found = new Set(listing.filter((f) => configs.some((m) => m(f))));
  const add = (/** @type {string} */ from, /** @type {string} */ ref) => {
    const f = resolved(from, ref);
    if (f) found.add(f);
  };
  for (const suite of suites) {
    const command = scripts[suite.name.replace(/^npm (run )?/, "")] ?? "";
    for (const token of command.split(/[\s=]+/)) if (SOURCE.test(token) && !token.includes("*")) add("", token.replace(/^["']|["']$/g, ""));
  }
  for (const config of [...found]) {
    const text = textOf(config) ?? "";
    for (const m of text.matchAll(HOOK))
      for (const ref of literals(valueAt(text, /** @type {number} */ (m.index) + m[0].length))) {
        const f = resolved(path.posix.dirname(config), ref);
        if (f && SOURCE.test(f)) found.add(f);
      }
  }
  for (const file of found) for (const ref of imports(textOf(file) ?? "")) add(path.posix.dirname(file), ref);
  for (const file of WORKFLOWS) if (tracked.has(file)) found.add(file);
  return [...found].sort();
}

/**
 * The wiring `changed` touches; package.json counts by the scripts that run a suite or name a runner.
 * @param {string[]} changed
 * @param {{ base: Record<string, string>, head: Record<string, string> }} scripts package.json's at each side
 * @param {Set<string>} wired the wiring of the base and of the head
 */
export function wiringIn(changed, scripts, wired) {
  const files = changed.filter((f) => wired.has(f));
  const names = [...new Set([...Object.keys(scripts.base), ...Object.keys(scripts.head)])].filter(
    (n) => scripts.base[n] !== scripts.head[n] && runsTests(n, `${scripts.base[n] ?? ""} ${scripts.head[n] ?? ""}`),
  );
  if (changed.includes(PACKAGE) && names.length) files.push(`${PACKAGE} (${names.join(", ")})`);
  return files;
}

/** @typedef {{ file: string, title: string, issue: number, expires: string }} Quarantined */
/** @typedef {{ name: string, runs: { file: string, records: any[] }[] }} Artifact */
/** @typedef {{ open: boolean, labelled: boolean, created: number, body: string }} Ticket */
/**
 * `scope` is null only on a push to main or a release branch, whose scope job may skip a tree its pull request passed.
 * @typedef {{
 *   needs: Record<string, { result?: string, outputs?: Record<string, string> } | undefined>,
 *   artifacts: Artifact[],
 *   listing: string[],
 *   ledger: { head: unknown, base: unknown },
 *   tickets: Map<number, Ticket>,
 *   changed: string[],
 *   renamed: [string, string][],
 *   scope: Scope | null,
 *   now: number,
 *   suites?: typeof SUITES,
 *   specs?: string[] | null,
 * }} VerdictInput `specs` is the browser spec files a pull request runs; null when it is all of them.
 */

/** Head-controlled text is printed inside a workflow command, so it is escaped as one. */
export const escape = (/** @type {unknown} */ s) => String(s).slice(0, 400).replace(/%/g, "%25").replace(/\r/g, "%0D").replace(/\n/g, "%0A");

/** @param {unknown} ledger @returns {Quarantined[] | string} */
export function entries(ledger) {
  const list = /** @type {any} */ (ledger)?.quarantine;
  if (!Array.isArray(list)) return `${LEDGER} has no "quarantine" list`;
  const bad = list.find(
    (e) => typeof e?.file !== "string" || typeof e?.title !== "string" || !Number.isInteger(e?.issue) || typeof e?.expires !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(e.expires) || Number.isNaN(Date.parse(e.expires)),
  );
  return bad === undefined ? list : `${LEDGER} has an entry that is not {file, title, issue, expires: "YYYY-MM-DD"}: ${JSON.stringify(bad)}`;
}

const key = (/** @type {{ file: string, title: string }} */ r) => `${r.file}\0${r.title}`;

/**
 * Which head entries hold a skip. An entry the base does not hold exactly is an addition, which
 * lands only in a pull request touching the ledger alone. Every entry expires within
 * QUARANTINE_DAYS of its issue being opened, and an issue holds one test, so renewing means a new
 * issue for a test the base holds under none.
 * @param {Pick<VerdictInput, "ledger" | "tickets" | "changed" | "now">} input
 */
function quarantine({ ledger, tickets, changed, now }) {
  /** @type {string[]} */
  const problems = [];
  const head = entries(ledger.head);
  const base = ledger.base === null ? [] : entries(ledger.base);
  for (const l of [head, base]) if (typeof l === "string") problems.push(l);
  const list = typeof head === "string" ? [] : head;
  const baseList = typeof base === "string" ? [] : base;
  const exact = (/** @type {Quarantined} */ e) => `${key(e)}\0${e.issue}\0${e.expires}`;
  const held = new Set(baseList.map(exact));
  const alone = changed.length === 1 && changed[0] === LEDGER;
  if (list.length > QUARANTINE_CAP) problems.push(`${LEDGER} holds ${list.length} entries, over its cap of ${QUARANTINE_CAP}`);
  /** @type {Set<string>} */
  const holds = new Set();
  for (const e of list) {
    const red = problems.length;
    const expiry = Date.parse(e.expires) + DAY;
    if (!held.has(exact(e)) && !alone) problems.push(`${LEDGER} adds ${named(e)} (#${e.issue}) beside other changes; a quarantine lands in a pull request of its own`);
    if (now >= expiry) problems.push(`${LEDGER}'s quarantine of ${named(e)} expired on ${e.expires}`);
    for (const other of [...list, ...baseList]) {
      if (other.issue === e.issue && key(other) !== key(e)) problems.push(`${LEDGER} holds ${named(e)} under #${e.issue}, which already holds ${named(other)}; an issue quarantines one test`);
      if (other.issue !== e.issue && key(other) === key(e) && baseList.includes(other)) problems.push(`${LEDGER} moves ${named(e)} from #${other.issue} to #${e.issue}; a quarantine is not renewed under a new issue`);
    }
    const t = tickets.get(e.issue);
    if (!t?.open || !t.labelled) problems.push(`${LEDGER} holds ${named(e)} under #${e.issue}, which is not an open issue labelled ${LABEL}`);
    else if (!t.body.includes(e.file) || !t.body.includes(e.title)) problems.push(`${LEDGER} holds ${named(e)} under #${e.issue}, whose body does not name that test's file and title; an issue names the one test it quarantines`);
    else if (Date.parse(e.expires) > Math.floor(t.created / DAY) * DAY + QUARANTINE_DAYS * DAY)
      problems.push(`${LEDGER} quarantines ${named(e)} until ${e.expires}, more than ${QUARANTINE_DAYS} days after #${e.issue} was opened`);
    if (problems.length === red && list.length <= QUARANTINE_CAP) holds.add(key(e));
  }
  return { problems, holds };
}
const named = (/** @type {{ file: string, title: string }} */ r) => `${r.file} › ${r.title}`;

/**
 * Each shard's newest attempt: re-running a failed job replaces what it said before. A browser shard
 * past `browserShards` is an earlier attempt's, whose split was wider.
 * @param {Artifact[]} artifacts
 * @param {number} browserShards
 */
function attempts(artifacts, browserShards) {
  /** @type {string[]} */
  const problems = [];
  const parsed = [];
  for (const a of artifacts) {
    const m = NAME.exec(a.name);
    if (!m) problems.push(`artifact ${a.name} is not named ${ARTIFACT_PREFIX}<job>-<shard>-<attempt>`);
    else parsed.push({ ...a, job: m[1], shard: m[2], attempt: Number(m[3]) });
  }
  /** @type {Map<string, number>} */
  const newest = new Map();
  for (const a of parsed) newest.set(`${a.job}/${a.shard}`, Math.max(newest.get(`${a.job}/${a.shard}`) ?? 0, a.attempt));
  return { problems, parsed: parsed.filter((a) => (a.job !== "browser" || Number(a.shard) <= browserShards) && newest.get(`${a.job}/${a.shard}`) === a.attempt) };
}

/** How many shards the scope job's newest attempt split the browser suite into. */
const browserShardsOf = (/** @type {VerdictInput["needs"]} */ needs) => Number(needs.scope?.outputs?.["shard-count"]) || Infinity;

/** A test's tries in one results file, in the project it ran in. */
const tries = (/** @type {any} */ r) => `${key(r)}\0${r.project ?? ""}`;

/**
 * Every test that passed only on a second try: green, and named on the run for whoever fixes it.
 * @param {Artifact[]} artifacts
 * @param {number} [browserShards]
 * @returns {string[]}
 */
export function flaky(artifacts, browserShards = Infinity) {
  const passedLate = attempts(artifacts, browserShards).parsed.flatMap((a) => a.runs.flatMap((run) => {
    const failed = new Set(run.records.filter((r) => r?.type === "test" && r.status === "failed").map(tries));
    // jest reports a retried test once, by its last try; Playwright each try.
    return run.records.filter((r) => r?.type === "test" && r.status === "passed" && r.attempt > 0 && (run.records[0]?.runner === "jest" || failed.has(tries(r))));
  }));
  return [...new Set(passedLate.map(named))];
}

/**
 * @param {VerdictInput} input
 * @returns {string[]} every reason the run is red; none is green
 */
export function verdict({ needs, artifacts, listing, ledger, tickets, changed, renamed, scope, now, suites = SUITES, specs = null }) {
  const { problems, parsed } = attempts(artifacts, browserShardsOf(needs));
  const { problems: ledgerProblems, holds: quarantined } = quarantine({ ledger, tickets, changed, now });
  problems.push(...ledgerProblems);
  for (const [from, to] of renamed)
    for (const s of suites) if (s.lists(from) && !s.lists(to)) problems.push(`${from} is renamed to ${to}, out of ${s.name}'s listing`);
  const judged = new Set(suites.flatMap((s) => s.jobs));
  for (const job of Object.keys(needs)) {
    if (!judged.has(job) && !NON_TEST_JOBS.includes(job)) problems.push(`CI gate needs ${job}, which is neither a judged test job (SUITES) nor in NON_TEST_JOBS in tools/ci/test-verdict.mjs`);
  }
  for (const a of parsed) if (!judged.has(a.job)) problems.push(`${a.name} is from ${a.job}, which no suite in SUITES judges`);
  for (const job of judged) if (!JOBS.includes(job)) problems.push(`${job} runs a suite, but tools/ci/scopeOf.mjs's JOBS does not say when it runs`);
  if (scope)
    for (const job of JOBS) if (needs[job]?.result === "skipped" && scope[job]) problems.push(`${job} was skipped, but tools/ci/scopeOf.mjs runs it for this change`);

  /** @type {Set<string>} */
  const passed = new Set();
  /** @type {Set<string>} */
  const filesPassed = new Set();
  /** @type {{ file: string, title: string, status: string }[]} */
  const unrun = [];
  for (const suite of suites) {
    for (const job of suite.jobs) {
      const result = needs[job]?.result;
      if (result === undefined) problems.push(`CI gate does not need ${job}, so ${suite.name} is not judged`);
      if (result === undefined || result === "skipped") continue;
      const mine = parsed.filter((a) => a.job === job);
      if (!mine.length) problems.push(`${job} ran (${result}) and uploaded no ${ARTIFACT_PREFIX}${job}-* results`);
      let passes = 0;
      for (const a of mine) {
        if (!a.runs.length) problems.push(`${a.name} holds no results file`);
        for (const run of a.runs) {
          const where = `${a.name}/${run.file}`;
          const [first] = run.records;
          const last = run.records.at(-1);
          if (first?.type !== "run" || first.runner !== suite.runner) problems.push(`${where} is not a ${suite.runner} results file`);
          else if (!Array.isArray(first.filters) || first.filters.length) problems.push(`${where} ran filtered by name (${[first.filters].flat().join(", ") || "unrecorded"}); a filtered-out test reports nothing at all`);
          if (last?.type !== "end") problems.push(`${where} ends before its runner finished`);
          else if (last.ok !== true) problems.push(`${where}: ${suite.runner} reported the run as not green`);
          const passedOnce = new Set(run.records.filter((r) => r?.type === "test" && r.status === "passed").map(tries));
          /** @type {Set<string>} */
          const seen = new Set();
          for (const r of run.records) {
            if (r?.type !== "test") {
              if (r?.type !== "run" && r?.type !== "end") problems.push(`${where} holds a record that is not a result (${String(r?.type)})`);
              continue;
            }
            const once = `${key(r)}\0${r.project ?? ""}\0${r.attempt ?? 0}`;
            if (!r.suite && seen.has(once)) problems.push(`${named(r)} is reported twice in ${where}; one title's pass would be heard for the other`);
            seen.add(once);
            if (r.status === "failed" && !((r.retries ?? 0) > 0 && passedOnce.has(tries(r)))) problems.push(`${named(r)} failed`);
            if ((r.attempt ?? 0) > RETRIES || (r.retries ?? 0) > RETRIES) problems.push(`${named(r)} ran with too many retries (attempt ${r.attempt ?? 0}, ${r.retries ?? 0} allowed); one is the limit`);
            if (r.status === "passed") {
              passed.add(key(r));
              if (!r.suite) filesPassed.add(r.file);
              passes++;
            } else if (r.status === "skipped" || r.status === "todo") unrun.push(r);
            else if (r.status !== "failed") problems.push(`${named(r)} has an unknown status ${r.status}`);
          }
        }
      }
      if (mine.length && passes === 0) problems.push(`${job} heard no test pass`);
    }
    if (!suite.jobs.some((j) => needs[j]?.result && needs[j]?.result !== "skipped")) continue;
    const listed = listing.filter(suite.lists);
    if (listed.length < suite.floor) problems.push(`${suite.name} lists ${listed.length} test files, under its floor of ${suite.floor}`);
    const runs = suite.runner === "playwright" && specs ? listed.filter((f) => specs.includes(f)) : listed;
    for (const f of runs) if (!filesPassed.has(f)) problems.push(`${f} is in ${suite.name}'s listing and no test in it passed`);
  }
  for (const r of unrun) {
    if (!passed.has(key(r)) && !quarantined.has(key(r))) problems.push(`${named(r)} was ${r.status === "todo" ? "left todo" : "skipped"}, never passed elsewhere in the run, and is not quarantined in ${LEDGER}`);
  }
  return [...new Set(problems)];
}

/** @param {string} text */
const records = (text) =>
  text
    .split("\n")
    .filter(Boolean)
    .map((l) => {
      try {
        return JSON.parse(l);
      } catch {
        return { type: "unreadable" };
      }
    });

/** @param {string} dir one subdirectory per artifact, as downloaded */
export function readArtifacts(dir) {
  return readdirSync(dir, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => ({
      name: d.name,
      runs: readdirSync(path.join(dir, d.name), { recursive: true, encoding: "utf8" })
        .filter((f) => f.endsWith(".jsonl"))
        .sort()
        .map((f) => ({ file: f.split(path.sep).join("/"), records: records(readFileSync(path.join(dir, d.name, f), "utf8")) })),
    }));
}

/** @typedef {(args: string[], each?: string[]) => string} Exec */
/** How many downloads at once: `gh run download` of a pattern takes its artifacts one by one, 14 s of a pull request's wait. */
const AT_ONCE = 6;
/** With `each`, one `gh` for every value, `{}` in `args` standing for it; any that fails fails the call. @type {Exec} */
export const gh = (args, each) =>
  execFileSync(each ? "xargs" : "gh", each ? ["-P", String(AT_ONCE), "-I{}", "gh", ...args] : args, {
    encoding: "utf8",
    input: each ? each.map((v) => `${v}\n`).join("") : "",
    stdio: "pipe",
    maxBuffer: 256 * 1024 * 1024,
    timeout: 5 * 60_000,
  });
/** @type {Exec} */
const git = (args) => execFileSync("git", args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], maxBuffer: 64 * 1024 * 1024 });
/** @param {number} seconds */
const pause = (seconds) => void Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, seconds * 1000);

/** @param {unknown} err */
const failure = (err) => {
  const said = String(/** @type {{ stderr?: unknown }} */ (err)?.stderr ?? "").trim();
  return [String(err instanceof Error ? err.message : err).split("\n")[0], said].filter(Boolean).join(": ");
};

/**
 * @param {Exec} hub
 * @param {string[]} args
 * @param {string[]} names
 * @param {string} dir
 * @param {(seconds: number) => void} sleep
 * @param {(line: string) => void} log
 */
function download(hub, args, names, dir, sleep, log) {
  for (let attempt = 0; ; attempt++) {
    try {
      hub(args, names);
      return;
    } catch (err) {
      if (attempt >= RETRY_WAITS_S.length) throw err;
      log(`::warning::${escape(`downloading the results failed (${failure(err)}); trying again in ${RETRY_WAITS_S[attempt]} s`)}`);
      rmSync(dir, { recursive: true, force: true });
      mkdirSync(dir);
      sleep(RETRY_WAITS_S[attempt] ?? 0);
    }
  }
}

/** @param {string} status `git diff --name-status -z`, whose renames carry two paths */
export function renames(status) {
  const f = status.split("\0");
  /** @type {[string, string][]} */
  const out = [];
  for (let i = 0; i < f.length - 1; ) {
    const s = f[i] ?? "";
    if (/^[RC]/.test(s)) {
      if (s[0] === "R") out.push([f[i + 1] ?? "", f[i + 2] ?? ""]);
      i += 3;
    } else i += 2;
  }
  return out;
}

/**
 * @param {Exec} at
 * @param {string} rev
 */
function ledgerAt(at, rev) {
  if (!at(["ls-tree", "--name-only", rev, "--", LEDGER]).trim()) return null;
  return JSON.parse(at(["show", `${rev}:${LEDGER}`]));
}

/**
 * @param {Exec} at
 * @param {string} rev
 * @param {string} file
 */
const textAt = (at, rev, file) => (at(["ls-tree", "--name-only", rev, "--", file]).trim() === file ? at(["show", `${rev}:${file}`]) : null);

/**
 * @param {Exec} at
 * @param {string} rev
 * @returns {Record<string, string>}
 */
function scriptsAt(at, rev) {
  try {
    const scripts = JSON.parse(textAt(at, rev, PACKAGE) ?? "{}")?.scripts;
    return scripts && typeof scripts === "object" ? scripts : {};
  } catch {
    return {};
  }
}

/**
 * `HEAD` is the commit the run tested; `BASE` the base branch's tip it merges onto, main's tip for
 * a dispatch or a schedule, or `HEAD` on a push to main or a release branch alone. `NEEDS` is the workflow's
 * `toJSON(needs)`; `EVENT` and `REF` are the run's `github.event_name` and `github.ref`.
 * @param {Record<string, string | undefined>} env
 * @param {{ gh?: Exec, git?: Exec, log?: (line: string) => void, sleep?: (seconds: number) => void }} [io]
 */
export function run(env, { gh: hub = gh, git: at = git, log = console.log, sleep = pause } = {}) {
  const repo = env.GITHUB_REPOSITORY ?? "";
  const runId = Number(env.GITHUB_RUN_ID);
  if (!/^[^/\s]+\/[^/\s]+$/.test(repo) || !Number.isInteger(runId) || runId <= 0 || !env.BASE) {
    log("::error::GITHUB_REPOSITORY, GITHUB_RUN_ID and BASE must name the run and the base it merges onto.");
    return 1;
  }
  const ownBase = env.EVENT === "push" && /^refs\/heads\/(main|release\/[^/]+)$/.test(env.REF ?? "");
  if (env.BASE === "HEAD" && !ownBase) {
    log(`::error::BASE is HEAD on a ${escape(env.EVENT)} of ${escape(env.REF)}; only a push to main or a release branch is its own base.`);
    return 1;
  }
  const dir = mkdtempSync(path.join(tmpdir(), "test-results-"));
  try {
    const needs = JSON.parse(env.NEEDS ?? "null") ?? {};
    const names = hub(["api", `repos/${repo}/actions/runs/${runId}/artifacts?per_page=100`, "--paginate", "--jq", `.artifacts[] | select(.name | startswith("${ARTIFACT_PREFIX}")) | .name`])
      .split("\n")
      .filter(Boolean);
    if (names.length) download(hub, ["run", "download", String(runId), "--repo", repo, "--name", "{}", "--dir", path.join(dir, "{}")], [...new Set(names)], dir, sleep, log);
    const artifacts = readArtifacts(dir);
    if (artifacts.length !== new Set(names).size) log(`::error::${artifacts.length} of ${new Set(names).size} results artifacts arrived`);
    const ledger = { head: ledgerAt(at, "HEAD") ?? { quarantine: [] }, base: ledgerAt(at, env.BASE) };
    const issues = new Set(typeof entries(ledger.head) === "string" ? [] : /** @type {Quarantined[]} */ (entries(ledger.head)).map((e) => e.issue));
    /** @type {Map<number, Ticket>} */
    const tickets = new Map();
    for (const n of issues) {
      const t = JSON.parse(hub(["api", `repos/${repo}/issues/${n}`, "--jq", `{state, created_at, body: (.body // ""), pr: (.pull_request != null), labels: [.labels[].name]}`]));
      tickets.set(n, { open: t.state === "open" && !t.pr, labelled: t.labels.includes(LABEL), created: Date.parse(t.created_at), body: String(t.body) });
    }
    const listing = at(["ls-tree", "-r", "-z", "--name-only", "HEAD"]).split("\0").filter(Boolean);
    const own = env.BASE === "HEAD";
    const changed = own ? [] : at(["diff", "--no-renames", "--name-only", "-z", env.BASE, "HEAD"]).split("\0").filter(Boolean);
    const renamed = own ? [] : renames(at(["diff", "-M", "--name-status", "-z", env.BASE, "HEAD"]));
    const reached = partsOf(changed, (f) => textAt(at, /** @type {string} */ (env.BASE), f), (f) => textAt(at, "HEAD", f));
    const scope = own ? null : scopeOf(reached);
    const scripts = { base: scriptsAt(at, env.BASE), head: scriptsAt(at, "HEAD") };
    const wiringAt = (/** @type {string} */ rev, /** @type {string[]} */ tree) => wiringOf(tree, (f) => textAt(at, rev, f), rev === "HEAD" ? scripts.head : scripts.base);
    const baseListing = own ? [] : at(["ls-tree", "-r", "-z", "--name-only", env.BASE]).split("\0").filter(Boolean);
    const files = own ? [] : wiringIn(changed, scripts, new Set([...wiringAt(env.BASE, baseListing), ...wiringAt("HEAD", listing)]));
    const e2e = "tests/e2e/";
    const all = listing.filter((f) => f.startsWith(e2e)).map((f) => f.slice(e2e.length)).filter(prSpec);
    const specs = env.EVENT === "pull_request" ? pullRequestSpecs(all, reached).map((f) => e2e + f) : null;
    const problems = verdict({ needs, artifacts, listing, ledger, tickets, changed, renamed, scope, now: Date.now(), specs });
    for (const f of flaky(artifacts, browserShardsOf(needs))) log(`::warning title=Flaky test::${escape(`${f} failed, then passed on its second try. Fix it (RULES.md 53).`)}`);
    const records = artifacts.reduce((n, a) => n + a.runs.reduce((m, r) => m + r.records.length, 0), 0);
    const wired = files.length ? `the runners' wiring changed (${files.join(", ")}), and the head's copy wrote every record judged here` : "";
    if (wired) log(`::notice title=Runners' wiring changed::${escape(wired)}`);
    for (const p of problems.slice(0, 100)) log(`::error::${escape(p)}`);
    if (problems.length > 100) log(`::error::and ${problems.length - 100} more`);
    const summary = `${artifacts.length} results artifacts, ${records} records: ${problems.length ? `${problems.length} problems (RULES.md 53)` : "every test that ran passed, and none was skipped unheard"}${wired ? `; ${wired}` : ""}`;
    log(summary.replace(/[\r\n]/g, " "));
    if (env.GITHUB_STEP_SUMMARY) appendFileSync(env.GITHUB_STEP_SUMMARY, `${summary}\n`);
    return problems.length || artifacts.length !== new Set(names).size ? 1 : 0;
  } catch (err) {
    log(`::error::the results could not be read: ${escape(failure(err))}`);
    return 1;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

if (isInvokedDirectly(process.argv[1], import.meta.url)) process.exitCode = run(process.env);
