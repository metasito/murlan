import { gh } from "../../scripts/lib/cli.mjs";
import { ghTracker } from "../agent/tracker.mjs";
import { decideVerdict, jobRowsOf, markFromAnnotations, type JobRow, type RunRow, type Tracker } from "./ciVerdict.ts";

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
 * Its own label, so no burst of other tickets can push the one issue the duplicate check needs to see
 * out of the window drawn over it.
 */
export const MAIN_RED_LABEL = "main-red";
const MAIN_RED_LABELS = ["ready-for-agent", "size:S", MAIN_RED_LABEL];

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

/**
 * The browser suite runs on every push to main but a docs-only one, whose green is evidence of nothing.
 * The other jobs may skip beside it: the merged pull request passed them on the same tree.
 */
const ranTheSuite = (jobs: JobRow[]) => jobs.some((j) => j.name.startsWith("Browser tests") && j.conclusion !== "skipped");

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
    "## Definition of done",
    "",
    "- [ ] The cause is fixed at its source, and the newest `ci.yml` run on `main` is green.",
    "",
    "Filed by `tools/ci/mainHealth.ts`, which",
    "`.github/workflows/workflow-watch.yml` runs on a schedule. While this is open, a later red run is a",
    "comment here and moves the run id in the title, which is what keeps one run from being told twice.",
  ].join("\n");
}

/** Runs `gh` and returns its stdout. A non-zero exit throws. */
export type Gh = (args: string[]) => string;

const ghCli: Gh = (args) => gh(args);

function jobRows(t: Tracker, runId: number): JobRow[] {
  const jobs = jobRowsOf(t.runJobs(runId));
  markFromAnnotations(jobs, t);
  return jobs;
}

interface Reading {
  run?: MainRun;
  jobs: JobRow[];
}

/** Main's newest run that speaks for it, or its newest run when none does. */
function readMain(t: Tracker): Reading {
  // A pull request from a fork's own `main` matches the branch too, and its job names are a stranger's words.
  const runs: MainRun[] = t.ciRuns({ branch: "main", limit: RUNS_BACK }).filter((r) => r.event !== "pull_request");
  let newest: Reading | undefined;
  for (const run of runs) {
    const reading = { run, jobs: run.status === "completed" ? jobRows(t, run.databaseId) : [] };
    if (speaks(run, reading.jobs)) return reading;
    newest ??= reading;
  }
  return newest ?? { jobs: [] };
}

/**
 * Reads `main` and files the issue if it is red and unreported. Returns what happened; nothing
 * here prints.
 *
 * It never throws: GitHub briefly unreachable is not a red main.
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
