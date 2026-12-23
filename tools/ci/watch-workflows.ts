/**
 * Files every workflow on `main` that nobody opens when it goes red: one that runs on a schedule, and one
 * GitHub no longer starts. Run by .github/workflows/workflow-watch.yml, from outside the workflows it
 * reads: a run that never started has no step of its own to report from.
 *
 *   GH_TOKEN=… node tools/ci/watch-workflows.ts    → exits 1 when a workflow could not be read
 *
 * One open issue per workflow, a comment on it for each later red run, closed by the first green one.
 * `ci.yml` is tools/loop/mainHealth.ts's, under its own label.
 */
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { parse } from "yaml";
import { isInvokedDirectly } from "../../scripts/lib/entry.mjs";
import { gh as ghCli, REPO } from "../loop/cli.mjs";
import { decideVerdict, jobRowsOf, markFromAnnotations, type Tracker } from "../loop/ciVerdict.ts";
import { checkMain, type Gh } from "../loop/mainHealth.ts";
import { ghTracker } from "../loop/tracker.mjs";

const WORKFLOWS = path.resolve(import.meta.dirname, "..", "..", ".github", "workflows");
const MAIN_CI = "ci.yml";

export const WORKFLOW_RED_LABEL = "workflow-red";
export const titleOf = (file: string) => `Workflow red on main: ${file}`;

/** How many runs in a row must say nothing before that silence is itself the news: one is a cancelled or lost runner. */
export const STUCK = 3;
/** How far back a run of each kind is looked for. */
const RUNS_BACK = 20;

/** Every workflow file in the tree, and whether it runs on a schedule. */
export function watched(dir = WORKFLOWS): { file: string; scheduled: boolean }[] {
  const files = readdirSync(dir).filter((f) => /\.ya?ml$/.test(f)).sort();
  const found = files.map((file) => {
    const on = (parse(readFileSync(path.join(dir, file), "utf8")) as { on?: unknown } | null)?.on;
    return { file, scheduled: Array.isArray(on) ? on.includes("schedule") : on === "schedule" || (typeof on === "object" && on !== null && "schedule" in on) };
  });
  if (!found.some((w) => w.scheduled)) throw new Error(`no workflow under ${dir} runs on a schedule: the watcher is looking in the wrong place`);
  return found;
}

type Run = ReturnType<Tracker["ciRuns"]>[number];
/** `standing` is a red that every new run repeats, so a later run of it is no news on an issue already open. */
export type Health = { red: string; run?: Run; standing?: true } | { green: Run } | null;

/** Whether main's copy of the workflow ran: a branch's broken copy is that branch's. */
const ranMainsCopy = (run: Run) => ["pull_request_target", "workflow_run", "schedule"].includes(run.event) || (run.branch === "main" && run.event !== "pull_request");

function neverStarts(t: Tracker, file: string): Health {
  const newest = t.ciRuns({ workflow: file, status: "completed", limit: RUNS_BACK }).filter(ranMainsCopy).slice(0, STUCK);
  if (newest.length < STUCK || !newest.every((r) => r.conclusion === "startup_failure")) return null;
  return {
    red: `GitHub refuses to start it: its last ${STUCK} runs are \`startup_failure\`, so what it checks is checked by nobody. The run page's annotation says why; the API hides it`,
    run: newest[0],
    standing: true,
  };
}

/** The newest scheduled run that says something. A run whose every job was skipped says nothing, in either direction. */
function lastScheduled(t: Tracker, file: string): Health {
  const silent: { run: Run; reason: string }[] = [];
  for (const run of t.ciRuns({ workflow: file, branch: "main", event: "schedule", status: "completed", limit: RUNS_BACK })) {
    const jobs = jobRowsOf(t.runJobs(run.databaseId));
    if (jobs.length > 0 && jobs.every((j) => j.conclusion === "skipped")) continue;
    markFromAnnotations(jobs, t);
    const verdict = decideVerdict(run, jobs);
    if (verdict.pass) return { green: run };
    if (!verdict.infrastructure) return { red: verdict.failedStep ? `\`${verdict.failedStep}\` failed` : `the run ended in \`${run.conclusion}\``, run };
    silent.push({ run, reason: verdict.reason });
    if (silent.length === STUCK) return { red: `its last ${STUCK} scheduled runs measured nothing (${silent[0].reason})`, run: silent[0].run };
  }
  return null;
}

function healthOf(t: Tracker, { file, scheduled }: { file: string; scheduled: boolean }, state: string): Health {
  if (state === "disabled_inactivity") return { red: "GitHub disabled it for inactivity, so its schedule no longer runs", standing: true };
  return neverStarts(t, file) ?? (scheduled ? lastScheduled(t, file) : newestGreen(t, file));
}

/** What closes a never-starting workflow's issue when it has no schedule: any run that started. */
function newestGreen(t: Tracker, file: string): Health {
  const [run] = t.ciRuns({ workflow: file, status: "completed", limit: RUNS_BACK }).filter(ranMainsCopy);
  return run && run.conclusion !== "startup_failure" ? { green: run } : null;
}

/** Files, updates or closes `file`'s issue; returns what was done. */
function settle(t: Tracker, file: string, health: Health, open: { number: number; title: string }[]): string {
  const issue = open.find((i) => i.title === titleOf(file));
  if (!health) return "nothing to say";
  if ("green" in health) {
    if (!issue) return "green";
    t.closeIssue(issue.number, `Green again: [run](${health.green.url}).`);
    return `green, closed #${issue.number}`;
  }
  const { red, run, standing } = health;
  if (issue && standing) return `red, already #${issue.number}`;
  // A workflow with a reporter of its own files what it found; the same run is not told twice.
  if (run && t.writtenSince(run.createdAt).some((text) => text.includes(`/actions/runs/${run.databaseId}`))) return "red, already told";
  const news = `\`${file}\` on \`main\`: ${red}.${run ? ` [Run](${run.url})` : ""}`;
  if (issue) {
    t.followUp(issue.number, { comment: news });
    return `red, commented on #${issue.number}`;
  }
  const body = [news, "", "Filed by `.github/workflows/workflow-watch.yml`, which comments here on each later red run and closes this on the first green one."].join("\n");
  return `red, filed ${t.createIssue({ title: titleOf(file), body, labels: [WORKFLOW_RED_LABEL, "needs-triage"] })}`;
}

/** Every workflow in the tree that GitHub still runs, settled. One that cannot be read is an error of the watcher's, and stops no other. */
export function watchWorkflows({ gh, repo, dir = WORKFLOWS }: { gh: Gh; repo: string; dir?: string }): { lines: string[]; errors: string[] } {
  const t = ghTracker(gh, repo);
  const states = new Map(t.workflows().map((w) => [w.file, w.state]));
  const open = t.labelled(WORKFLOW_RED_LABEL);
  const lines: string[] = [];
  const errors: string[] = [];
  // Absent: not on main yet. Disabled by hand: the owner's own switch (health.yml until launch, #1303).
  const live = watched(dir).filter(({ file }) => states.has(file) && states.get(file) !== "disabled_manually");
  if (!live.some((w) => w.scheduled)) throw new Error("GitHub runs none of the tree's scheduled workflows");
  for (const workflow of live) {
    const { file } = workflow;
    try {
      const main = file === MAIN_CI ? checkMain({ gh, repo }) : undefined;
      if (main && main.state !== "unknown") {
        const issue = open.find((i) => i.title === titleOf(file));
        if (issue) t.closeIssue(issue.number, `Superseded: ${main.state === "green" ? "`main` is green" : "its red is filed as `main-red`"} (${main.why}).`);
        lines.push(`${file}: ${main.state}, ${main.why}`);
        continue;
      }
      lines.push(`${file}: ${settle(t, file, healthOf(t, workflow, states.get(file)!), open)}`);
    } catch (e) {
      errors.push(`${file}: ${(e as Error).message.split("\n")[0]}`);
    }
  }
  for (const issue of open) {
    if (live.some((w) => issue.title === titleOf(w.file))) continue;
    t.closeIssue(issue.number, "The workflow is gone or was disabled by hand, so nothing watches it any more.");
    lines.push(`closed #${issue.number}: its workflow is no longer watched`);
  }
  return { lines, errors };
}

if (isInvokedDirectly(process.argv[1], import.meta.url)) {
  const { lines, errors } = watchWorkflows({ gh: (args) => ghCli(args), repo: REPO });
  for (const line of lines) console.log(line);
  for (const error of errors) console.error(`::error::${error}`);
  process.exitCode = errors.length > 0 ? 1 : 0;
}
