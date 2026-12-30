import type { ghTracker } from "../agent/tracker.mjs";

const CI_GATE = "CI gate";

export interface RunRow {
  databaseId: number;
  conclusion: string | null;
  status: string;
  /** Optional so a caller reasoning about a single run need not invent one. */
  headSha?: string;
  attempt?: number;
}

export interface JobRow {
  name: string;
  conclusion: string | null;
  steps: number;
  status?: string;
  id?: number;
  timedOut?: boolean;
  /** GitHub shut its runner down mid-job, per the job's annotation. */
  runnerShutDown?: boolean;
  failedSteps?: string[];
}

/**
 * Only a job's check-run annotation tells a job stopped by its own `timeout-minutes` from one a
 * newer push cancelled (both read job and run `cancelled`, a cancelled step), and a runner GitHub
 * shut down from a failing suite (both read `failure`).
 */
export function markFromAnnotations(jobs: JobRow[], tracker: Pick<Tracker, "annotations">): void {
  const read = (job: JobRow) => {
    try {
      return tracker.annotations(job.id!) as string[];
    } catch {
      return [];
    }
  };
  for (const job of jobs) {
    if (job.steps === 0 || job.id === undefined) continue;
    if (job.conclusion === "failure") {
      job.runnerShutDown = read(job).some((m) => /^The runner has received a shutdown signal\b/.test(m));
    } else if (job.conclusion === "cancelled" && !jobs.some((j) => j.timedOut)) {
      job.timedOut = read(job).some((m) => /exceeded the maximum execution time/.test(m));
    }
  }
}

export interface Verdict {
  pass: boolean;
  /** A live run has not answered yet, which is not a failure. */
  waiting?: boolean;
  runId?: number;
  failedStep?: string;
  infrastructure?: boolean;
  reason: string;
}

/**
 * The verdict, from data only — never from a command's exit status.
 *
 * `gh pr checks --watch` sets its status from the run, but piped into anything that status belongs
 * to the pipe's last command, so a failed run reads as a pass. Here the answer comes from the run's
 * own `conclusion` field and nothing else.
 *
 * A job that finished with no steps ran nothing, so it says nothing about the diff: billing, a
 * quota or a runner failure looks identical to a red suite from outside. That is reported as
 * infrastructure rather than as a defect, because sending a fix agent after it hunts a bug no
 * suite ever reported. A run that cannot be found at all is the same case: an outage between
 * here and the API is indistinguishable from a branch nothing ever ran.
 */
export function decideVerdict(run: RunRow | undefined, jobs: JobRow[] = []): Verdict {
  if (!run) {
    return { pass: false, infrastructure: true, reason: "no run found for this branch" };
  }
  if (run.status !== "completed") {
    return { pass: false, waiting: true, runId: run.databaseId, reason: `run is still ${run.status}` };
  }
  if (run.conclusion === "success") {
    return { pass: true, runId: run.databaseId, reason: "ci.yml passed" };
  }
  // `CI gate` runs under `always()` and fails whenever another job did not pass: its red is the
  // cause only when no other job's is.
  const gate = jobs.find((j) => j.name === CI_GATE && j.conclusion === "failure");
  jobs = jobs.filter((j) => j.name !== CI_GATE);
  // A job that actually failed outranks one that ran nothing, and the order matters: a run that
  // fails fast cancels its siblings, and a cancelled job that never reached its first step is
  // stepless. A cancelled run is the same case: rereading it never changes its jobs, so a red among
  // them must reach the fix round.
  const realFailure = jobs.find((j) => j.conclusion === "failure" && j.steps > 0 && !j.runnerShutDown) ?? jobs.find((j) => j.timedOut);
  const shutDown = jobs.find((j) => j.runnerShutDown);
  if (!realFailure && shutDown) {
    return {
      pass: false,
      runId: run.databaseId,
      infrastructure: true,
      failedStep: shutDown.name,
      reason: `GitHub shut down ${shutDown.name}'s runner mid-job, so the run says nothing about the diff`,
    };
  }

  // ci.yml's concurrency group cancels an in-progress pull-request run on every new push, so this
  // is the common path, not an edge. Asked through the jobs instead, the ones that never started
  // carry conclusion null with zero steps and read as a stepless runner failure.
  if (run.conclusion === "cancelled" && !realFailure) {
    return { pass: false, runId: run.databaseId, infrastructure: true, reason: "the run was cancelled" };
  }

  // A skipped job reports zero steps too, and it means the opposite: its gate answered, rather
  // than the runner never starting. `android-build`/`ios-build` skip on every run that does not
  // need them, so counting them here would call every genuinely red run infrastructure and stop
  // `driveToGreen` from ever sending a fix agent. `cancelled` is the same: the run was stopped
  // from outside, so the job says nothing about the runner either. `null` is a job that never
  // started, which is the same: it is not evidence that the runner failed.
  const stepless = jobs.filter(
    (j) =>
      j.conclusion !== null &&
      j.conclusion !== "success" &&
      j.conclusion !== "skipped" &&
      j.conclusion !== "cancelled" &&
      j.steps === 0,
  );
  if (!realFailure && stepless.length > 0) {
    return {
      pass: false,
      runId: run.databaseId,
      infrastructure: true,
      failedStep: stepless[0].name,
      reason: `${stepless[0].name} ran no steps, so the run says nothing about the diff`,
    };
  }
  // The gate's own log names the job it saw fail or cancelled, so it is the fix round's payload.
  if (!realFailure && gate) {
    return {
      pass: false,
      runId: run.databaseId,
      failedStep: CI_GATE,
      reason: `${CI_GATE} failed while no other job did; its log names the job it saw fail`,
    };
  }

  return {
    pass: false,
    runId: run.databaseId,
    failedStep: realFailure?.name,
    reason: realFailure?.timedOut
      ? `${realFailure.name} ran past its timeout-minutes`
      : `ci.yml concluded ${run.conclusion}`,
  };
}

const PLAYWRIGHT_FAILURE = /^\s*(?:\d+\)\s*)?\[[\w.-]+\]\s*›\s*(\S+):\d+:\d+\s*›\s*(.+?)\s*$/gm;
const JEST_FAILURE = /^FAIL\s+(?:[^\s/\\]+\s+)?(\S*[/\\]\S*)/gm;
// `npm test`'s spec reporter, not TAP: each recap entry is this file:line:col line immediately
// followed by the `✖ <name> (<n>ms)` line naming it.
const NODE_TEST_FAILURE = /^test at (\S+):\d+:\d+\r?\n✖ (.+?) \([\d.]+ms\)\s*$/gm;

export function failingTestIds(fullLog: string): string[] {
  const ids: string[] = [];
  const seen = new Set<string>();
  const add = (id: string) => {
    if (seen.has(id)) return;
    seen.add(id);
    ids.push(id);
  };

  const playwright = (text: string) => [...text.matchAll(PLAYWRIGHT_FAILURE)].map((m) => `${m[1]} › ${m[2]}`);
  const bare = (id: string) => id.replace(/\s*─+$/, "");
  const recap = (kind: string) => new Set([...fullLog.matchAll(new RegExp(`^\\s*\\d+ ${kind}\\s*\\n((?:\\s*\\[[^\\n]*(?:\\n|$))+)`, "gm"))].flatMap((m) => playwright(m[1])).map(bare));
  const [failed, flaky] = [recap("failed"), recap("flaky")];
  for (const id of playwright(fullLog)) if (!flaky.has(bare(id)) || failed.has(bare(id))) add(id);
  for (const m of fullLog.matchAll(JEST_FAILURE)) add(m[1]);
  for (const m of fullLog.matchAll(NODE_TEST_FAILURE)) add(`${m[1]} › ${m[2]}`);

  return ids;
}

export type Tracker = ReturnType<typeof ghTracker>;

/** A run's jobs as the verdict reads them, from the tracker's REST jobs. */
export function jobRowsOf(jobs: ReturnType<Tracker["runJobs"]>): JobRow[] {
  return jobs.map((j) => ({
    name: j.name,
    conclusion: j.conclusion,
    status: j.status,
    steps: j.steps.length,
    id: j.databaseId,
    failedSteps: j.steps.filter((st) => st.conclusion === "failure").map((st) => String(st.name)),
  }));
}
