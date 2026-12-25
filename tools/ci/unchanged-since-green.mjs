// Whether tonight's scheduled run of a job would only repeat one that passed (.github/workflows/soak.yml).
//
//   GH_TOKEN=… GH_REPO=… GITHUB_SHA=… node tools/ci/unchanged-since-green.mjs <workflow file> <job name>
//                                              → "unchanged=true" or "unchanged=false", for $GITHUB_OUTPUT
import { execFileSync } from "node:child_process";
import { isInvokedDirectly } from "../../scripts/lib/entry.mjs";

/**
 * How old a pass may be and still excuse a night. A nightly run comes a day after the last and up to
 * twenty hours late, so five days keeps two real runs less than a week apart.
 */
export const FLOOR_DAYS = 5;

/**
 * A night the job skipped measured nothing, so it is looked past: counted as a pass, it would excuse the
 * next one, and that the next, for ever.
 * @param {{ sha: string, createdAt: string, conclusion: () => string | undefined }[]} runs the workflow's scheduled runs, newest first; `conclusion` is the job's
 */
export function unchangedSinceGreen(runs, sha, now = Date.now()) {
  for (const run of runs) {
    if (now - Date.parse(run.createdAt) >= FLOOR_DAYS * 24 * 60 * 60 * 1000) return false;
    const conclusion = run.conclusion();
    if (conclusion === "skipped") continue;
    return conclusion === "success" && run.sha === sha;
  }
  return false;
}

if (isInvokedDirectly(process.argv[1], import.meta.url)) {
  const [workflow, job] = process.argv.slice(2);
  const { GH_REPO, GITHUB_SHA } = process.env;
  if (!workflow || !job || !GH_REPO || !GITHUB_SHA) throw new Error("usage: GH_REPO=… GITHUB_SHA=… unchanged-since-green.mjs <workflow file> <job name>");
  const api = (path) => JSON.parse(execFileSync("gh", ["api", `repos/${GH_REPO}/actions/${path}`], { encoding: "utf8" }));
  const runs = api(`workflows/${workflow}/runs?event=schedule&branch=main&status=completed&per_page=20`).workflow_runs.map((run) => ({
    sha: run.head_sha,
    createdAt: run.created_at,
    conclusion: () => api(`runs/${run.id}/jobs`).jobs.find((j) => j.name === job)?.conclusion,
  }));
  console.log(`unchanged=${unchangedSinceGreen(runs, GITHUB_SHA)}`);
}
