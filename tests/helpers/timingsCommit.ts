// Who commits the weekly browser timings to main, and which run may. ci.yml's browser-report commits them itself
// until it keeps `weekly-e2e-report`; from then on e2e-timings.yml does, which without that report commits nothing.
import { allSteps, loadWorkflow, workflowFiles, type Job, type Step, type Workflow } from "./workflow.ts";

export const WEEKLY_REPORT = "weekly-e2e-report";
/** The weekly cron with every browser shard green: a red run's durations are not a measurement. */
export const MEASURED = "${{ github.event.schedule == '17 4 * * 1' && needs.browser.result == 'success' }}";
export const CI_INSTALL_IF = "${{ !cancelled() && steps.regen.outcome == 'success' && env.COMMIT_TIMINGS == 'true' }}";
export const CI_COMMIT_IF = "${{ !cancelled() && steps.install.outcome == 'success' }}";
export const FOLLOWS_SCHEDULE = "github.event.workflow_run.event == 'schedule'";
const HAS_REPORT = "steps.report.outputs.count != '0'";

export interface Committer {
  file: string;
  id: string;
  job: Job;
  step: Step;
}

const commits = (step: Step) => /\bgit commit\b[^\n]*tests\/e2e\/timings\.json/.test(step.run ?? "");

/** Every step of `workflow` that commits tests/e2e/timings.json. */
export const committersIn = (file: string, workflow: Workflow): Committer[] =>
  Object.entries(workflow.jobs).flatMap(([id, job]) => (job.steps ?? []).filter(commits).map((step) => ({ file, id, job, step })));

/** Every step of every workflow that does; throws when e2e-timings.yml's is not among them. */
export function timingsCommitters(): Committer[] {
  const found = workflowFiles().flatMap((file) => committersIn(file, loadWorkflow(file)));
  if (!found.some((c) => c.file === "e2e-timings.yml")) throw new Error("no step of e2e-timings.yml commits tests/e2e/timings.json");
  return found;
}

/** Whether `ci` hands its weekly report to e2e-timings.yml. */
export const keepsReport = (ci: Workflow): boolean => allSteps(ci).some((s) => s.with?.name === WEEKLY_REPORT);

/** What lets `committer` run on something other than a green weekly run's measurements, or without its packages. */
export function gateProblems({ file, job, step }: Committer): string[] {
  const steps = job.steps ?? [];
  const at = steps.indexOf(step);
  const install = steps.findIndex((s) => s.uses === "./.github/actions/install");
  const want = (what: string, is: unknown, expected: unknown) => (is === expected ? [] : [`${file}: ${what} is ${String(is)}, not ${String(expected)}`]);
  const installed = install >= 0 && install < at ? [] : [`${file}: the commit's gate imports \`yaml\`, and nothing installs it first`];
  if (file === "ci.yml") {
    return [
      ...installed,
      ...want("COMMIT_TIMINGS", job.env?.COMMIT_TIMINGS, MEASURED),
      ...want("the install's id", steps[install]?.id, "install"),
      ...want("the install's condition", steps[install]?.if, CI_INSTALL_IF),
      ...want("the commit's condition", step.if, CI_COMMIT_IF),
    ];
  }
  if (file === "e2e-timings.yml") {
    return [
      ...installed,
      ...want("the job's condition", job.if, FOLLOWS_SCHEDULE),
      ...want("the first step's id", steps[0]?.id, "report"),
      ...steps.slice(1).flatMap((s) => want(`the condition of "${s.name ?? s.uses}"`, s.if, HAS_REPORT)),
    ];
  }
  return [`${file}: commits the timings too`];
}
