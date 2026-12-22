import { gh } from "./cli.mjs";
import { ghTracker } from "./tracker.mjs";
import { decideVerdict, failedLogArgs, failingTestIds, jobRowsOf, markFromAnnotations, stripLogPrefix, type JobRow, type RunRow, type Tracker } from "./ciVerdict.ts";

/**
 * Whether `main` itself is green, and filing a ticket when it is not.
 *
 * A branch going red parks its own ticket. `main` going red parks nothing — by then the merge has
 * happened and the worktree is gone — so it is filed as an issue, the only thing here that
 * outlives the process that found it.
 */

export interface MainRun extends RunRow {
  url?: string;
  attempt?: number;
  event?: string;
}

export interface FiledIssue {
  number: number;
  title: string;
  url?: string;
  state?: string;
}

export type MainHealth =
  | { state: "green"; why: string; runId: number; close: number[] }
  | { state: "unknown"; why: string }
  | { state: "file"; runId: number; failedStep?: string; url?: string; title: string; why: string }
  | { state: "again"; runId: number; failedStep?: string; url?: string; title: string; why: string; issue: FiledIssue }
  | { state: "filed"; runId: number; title: string; why: string; url?: string };

/**
 * Separate from `loop` because `loop` is a person's label too: a burst of hand-filed loop tickets
 * would push the one issue the duplicate check needs to see out of any window drawn over them.
 */
export const MAIN_RED_LABEL = "main-red";
const MAIN_RED_LABELS = ["ready-for-agent", "loop", "size:S", MAIN_RED_LABEL];

/**
 * The run id is the key, and it travels in the title so a duplicate is found by listing rather
 * than searching. GitHub's search index trails its own writes by minutes, so a dedupe that asks it
 * files a second issue for exactly the run it was written to deduplicate.
 */
export const titleFor = (runId: number) => `main went red: ci.yml run ${runId}`;

const RUN_IN_TITLE = /\bci\.yml run (\d+)\b/;

export const WINDOW = 10;

/** How many of main's newest runs are searched for one that says something: a day of merges, each skipping its suite. */
export const RUNS_BACK = 40;

/** ci.yml's jobs that a run may skip while its suite ran: the device compiles are weekly, the budget a pull request's. */
export const DEVICE_JOBS = ["Android compiles", "iOS compiles"];
export const OWN_TRIGGER_JOBS = [...DEVICE_JOBS, "Timing budget"];

/** A merge whose pull request already passed that tree skips its suite and still concludes success: evidence of nothing. */
const ranTheSuite = (jobs: JobRow[]) =>
  jobs.some((j) => j.conclusion !== "skipped") && !jobs.some((j) => j.conclusion === "skipped" && !OWN_TRIGGER_JOBS.includes(j.name));

/** Whether a completed run answers for main at all, green or red. */
function speaks(run: MainRun, jobs: JobRow[]): boolean {
  const verdict = decideVerdict(run, jobs);
  return verdict.pass ? ranTheSuite(jobs) : !verdict.infrastructure && !verdict.waiting;
}

const runOf = (issue: FiledIssue) => Number(RUN_IN_TITLE.exec(issue.title ?? "")?.[1]);

export function alreadyFiled(runId: number, issues: FiledIssue[]): FiledIssue | undefined {
  return issues.find((i) => runOf(i) === runId);
}

/** Only issues naming an older run: run ids only climb, so one naming a newer run is news this green predates. */
function staleIssues(greenRunId: number, issues: FiledIssue[]): number[] {
  return issues.filter((i) => i.state === "OPEN" && runOf(i) < greenRunId).map((i) => i.number);
}

/**
 * Routed through the same `decideVerdict` as every branch read, so its two not-the-diff answers —
 * a cancelled run, a stepless runner failure — do not file. Neither is `main` being broken, and a
 * ticket for either sends someone after a bug no suite reported.
 */
export function decideMainHealth(
  run: MainRun | undefined,
  jobs: JobRow[],
  issues: FiledIssue[],
): MainHealth {
  const verdict = decideVerdict(run, jobs);
  if (verdict.pass && !ranTheSuite(jobs)) return { state: "unknown", why: "ci.yml passed with its suite skipped" };
  if (verdict.pass && run) {
    return { state: "green", why: verdict.reason, runId: run.databaseId, close: staleIssues(run.databaseId, issues) };
  }
  if (!run || verdict.infrastructure || verdict.waiting || verdict.runId === undefined) {
    return { state: "unknown", why: verdict.reason };
  }

  const runId = verdict.runId;
  const title = titleFor(runId);
  const why = verdict.failedStep ? `${verdict.failedStep} failed` : verdict.reason;
  const open = issues.find((i) => i.state === "OPEN" && runOf(i));
  const seen = alreadyFiled(runId, issues) ?? (open && runOf(open) > runId ? open : undefined);
  if (seen) return { state: "filed", runId, title, why, url: seen.url };
  const red = { runId, failedStep: verdict.failedStep, url: run.url, title, why };
  return open ? { state: "again", ...red, issue: open } : { state: "file", ...red };
}

type Red = Extract<MainHealth, { state: "file" | "again" }>;

const factsOf = (health: Red, headSha?: string) => [
  `- run: ${health.url ?? `id ${health.runId}`}`,
  `- commit: ${headSha ?? "not reported"}`,
  `- failing job: ${health.failedStep ?? "not reported by the API"}`,
];

export function bodyFor(health: Red, headSha?: string): string {
  return [
    "The newest `ci.yml` run on `main` that ran its suite failed.",
    "",
    ...factsOf(health, headSha),
    "",
    "Every ticket cut from here inherits the failure and reads it as its own.",
    "",
    "Filed by `tools/loop/mainHealth.ts`, which the loop runs before each ticket and",
    "`.github/workflows/workflow-watch.yml` runs on a schedule. While this is open, a later red run is a",
    "comment here and moves the run id in the title, which is what keeps one run from being told twice.",
  ].join("\n");
}

/** Runs `gh` and returns its stdout. A non-zero exit throws. */
export type Gh = (args: string[]) => string;

const ghCli: Gh = (args) => gh(args);

function jobRows(t: Tracker, runId: number, attempt?: number): JobRow[] {
  const jobs = jobRowsOf(t.runJobs(runId, { attempt }));
  markFromAnnotations(jobs, t);
  return jobs;
}

interface Reading {
  run?: MainRun;
  jobs: JobRow[];
}

/** Main's newest run, whatever it says. Its jobs are fetched only when the answer can turn on them. */
function newestRun(t: Tracker): Reading {
  const [run]: MainRun[] = t.ciRuns({ branch: "main", limit: 1 });
  if (!run || run.status !== "completed" || run.conclusion === "success") return { run, jobs: [] };
  return { run, jobs: jobRows(t, run.databaseId) };
}

/** Main's newest run that speaks for it, or its newest run when none does. */
function readMain(t: Tracker): Reading {
  const runs: MainRun[] = t.ciRuns({ branch: "main", limit: RUNS_BACK });
  let newest: Reading | undefined;
  for (const [i, run] of runs.entries()) {
    const reading = { run, jobs: run.status === "completed" ? jobRows(t, run.databaseId) : [] };
    if (speaks(run, reading.jobs)) return run.conclusion === "success" ? (redDevice(t, reading.jobs, runs.slice(i + 1)) ?? reading) : reading;
    newest ??= reading;
  }
  return newest ?? { jobs: [] };
}

/** The older run in which a device compile the green run skipped last ran, when it failed there. */
function redDevice(t: Tracker, green: JobRow[], older: MainRun[]): Reading | undefined {
  let skipped = green.filter((j) => DEVICE_JOBS.includes(j.name) && j.conclusion === "skipped").map((j) => j.name);
  for (const run of older.filter((r) => r.event === "schedule" && r.status === "completed")) {
    if (skipped.length === 0) return undefined;
    const ran = jobRows(t, run.databaseId).filter((j) => skipped.includes(j.name) && (j.conclusion === "success" || j.conclusion === "failure" || j.timedOut));
    const red = ran.filter((j) => j.conclusion !== "success");
    if (red.length > 0 && speaks(run, red)) return { run, jobs: red };
    skipped = skipped.filter((name) => !ran.some((j) => j.name === name));
  }
  return undefined;
}

/**
 * Reads `main` and files the issue if it is red and unreported. Returns what happened; nothing
 * here prints.
 *
 * It never throws: this runs before every ticket, and refusing to start one because GitHub was
 * briefly unreachable turns a check into an outage.
 */
export function checkMain({ repo, gh = ghCli }: { repo: string; gh?: Gh }): MainHealth {
  const t = ghTracker(gh, repo);
  try {
    const { run, jobs } = readMain(t);
    // `state: all`: a closed issue still means this run was reported. Listed, never searched: search trails its own writes.
    const health = decideMainHealth(run, jobs, t.labelled(MAIN_RED_LABEL, { state: "all", limit: WINDOW }));
    if (health.state === "green") {
      for (const issue of health.close) {
        try {
          t.closeIssue(issue, `main is green again: ci.yml run ${health.runId}.`);
        } catch {
          // A close that fails is retried by the next green read; it must not make green read as unknown.
        }
      }
    }
    if (health.state === "again") {
      t.followUp(health.issue.number, { title: health.title, comment: ["Still red.", "", ...factsOf(health, run?.headSha)].join("\n") });
      return { state: "filed", runId: health.runId, title: health.title, why: health.why, url: health.issue.url };
    }
    if (health.state !== "file") return health;
    const url = t.createIssue({ title: health.title, body: bodyFor(health, run?.headSha), labels: MAIN_RED_LABELS });
    return { state: "filed", runId: health.runId, title: health.title, why: health.why, url };
  } catch (e) {
    const [first] = String((e as Error).message).split("\n");
    return { state: "unknown", why: `could not read main — ${first}` };
  }
}

export interface MainFailures {
  runId: number;
  url?: string;
  ids: string[];
  /** The jobs main's red run failed, for a red whose step names no test id. */
  jobs?: string[];
  /** The ids failed attempt 1 of a green main's run, or of the pull-request run it inherited: flakes, not main's reds. */
  flaky?: true;
}

function failuresOf(gh: Gh, repo: string, run: RunRow, jobs: JobRow[], attempt?: number): string[] | null {
  const verdict = decideVerdict(run, jobs);
  if (verdict.pass || verdict.infrastructure) return null;
  const log = gh(failedLogArgs(repo, run.databaseId, jobs, verdict.failedStep, attempt));
  return failingTestIds(log.split("\n").map(stripLogPrefix).join("\n"));
}


/**
 * ci.yml's scope job skips main's suite when main's tree is a pull-request head's that already has a
 * green run, so main's green is that run's — and a rerun's green says nothing of its attempt 1.
 */
function inheritedFlakes(gh: Gh, repo: string, t: Tracker, main: MainRun): MainFailures | null {
  if (!main.headSha) return null;
  const head = t.prHeadOf(main.headSha);
  if (!head || t.treeOf(main.headSha) !== t.treeOf(head)) return null;
  const [source] = t.ciRuns({ commit: head, status: "success", limit: 1 });
  return source ? firstAttemptFlakes(gh, repo, t, source) : null;
}

/** A green run won on a rerun: attempt 1's failing ids, as flakes. */
function firstAttemptFlakes(gh: Gh, repo: string, t: Tracker, green: { databaseId: number; attempt?: number; url?: string }): MainFailures | null {
  if ((green.attempt ?? 1) < 2) return null;
  const first = t.run(green.databaseId, { attempt: 1 });
  const run: RunRow = { databaseId: green.databaseId, status: first.status ?? "", conclusion: first.conclusion ?? null };
  const ids = failuresOf(gh, repo, run, jobRows(t, green.databaseId, 1), 1);
  return ids ? { runId: green.databaseId, url: green.url && `${green.url}/attempts/1`, ids, flaky: true } : null;
}

/** Main's latest completed red run and its failing test ids, or a green main's rerun-hidden flakes; null when main has none to give, never a throw. */
export function mainFailures(gh: Gh, repo: string): MainFailures | null {
  const t = ghTracker(gh, repo);
  try {
    const { run, jobs } = newestRun(t);
    if (!run || run.status !== "completed") return null;
    if (run.conclusion === "success") return firstAttemptFlakes(gh, repo, t, run) ?? inheritedFlakes(gh, repo, t, run);
    const ids = failuresOf(gh, repo, run, jobs);
    const failed = jobs.filter((j) => j.conclusion === "failure" || j.timedOut).map((j) => j.name);
    return ids && { runId: run.databaseId, url: run.url, ids, jobs: failed };
  } catch {
    return null;
  }
}
