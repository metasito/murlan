// Who commits the weekly browser timings to main, and which run may: e2e-timings.yml, from the `weekly-e2e-report`
// ci.yml keeps; without that report it commits nothing.
import { loadWorkflow, workflowFiles, type Job, type Step } from "./workflow.ts";

export const WEEKLY_REPORT = "weekly-e2e-report";
/** The weekly cron with every browser shard green: a red run's durations are not a measurement. */
export const MEASURED = "${{ github.event.schedule == '17 4 * * 1' && needs.browser.result == 'success' }}";
export const FOLLOWS_SCHEDULE = "github.event.workflow_run.event == 'schedule'";
const HAS_REPORT = "steps.report.outputs.count != '0'";

interface Committer {
  file: string;
  id: string;
  job: Job;
  step: Step;
}

const commits = (step: Step) => /\bgit commit\b[^\n]*tests\/e2e\/timings\.json/.test(step.run ?? "");

/** Every step of every workflow that commits tests/e2e/timings.json; throws when none does. */
export function timingsCommitters(): Committer[] {
  const found = workflowFiles().flatMap((file) =>
    Object.entries(loadWorkflow(file).jobs).flatMap(([id, job]) => (job.steps ?? []).filter(commits).map((step) => ({ file, id, job, step }))),
  );
  if (found.length === 0) throw new Error("no step of any workflow commits tests/e2e/timings.json");
  return found;
}

/** What lets `committer` run on something other than a green weekly run's measurements, or without its packages. */
export function gateProblems({ file, job, step }: Committer): string[] {
  const steps = job.steps ?? [];
  const at = steps.indexOf(step);
  const install = steps.findIndex((s) => s.uses === "./.github/actions/install");
  const want = (what: string, is: unknown, expected: unknown) => (is === expected ? [] : [`${file}: ${what} is ${String(is)}, not ${String(expected)}`]);
  if (file !== "e2e-timings.yml") return [`${file}: commits the timings too`];
  return [
    ...(install >= 0 && install < at ? [] : [`${file}: the commit's gate imports \`yaml\`, and nothing installs it first`]),
    ...want("the job's condition", job.if, FOLLOWS_SCHEDULE),
    ...want("the first step's id", steps[0]?.id, "report"),
    ...steps.slice(1).flatMap((s) => want(`the condition of "${s.name ?? s.uses}"`, s.if, HAS_REPORT)),
  ];
}
