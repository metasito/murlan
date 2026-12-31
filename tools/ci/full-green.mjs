/**
 * Whether CI already passed the checked-out tree with every job and every browser spec: exit 0 if
 * so. ci.yml's gate marks such a tree with an artifact named `full-green-<tree>`, and a push of the
 * same tree asks here, giving the commit it pushed over: a dependency change since then is a no, as
 * main's run is what fills the caches every pull request restores. Any question unanswered is a no
 * too, so the suite runs.
 */
import { execFileSync } from "node:child_process";
import { isInvokedDirectly } from "../../scripts/lib/entry.mjs";

export const MARK = "full-green-";
const DEPENDENCIES = [".node-version", "package-lock.json", "patches"];

/**
 * @param {string} tree
 * @param {string} repo `owner/name`
 * @param {(route: string) => any} api
 * @returns {string | null} the run that passed it
 */
export function passedInFull(tree, repo, api) {
  for (const a of api(`repos/${repo}/actions/artifacts?name=${MARK}${tree}&per_page=20`).artifacts) {
    // A fork's run can upload any name, with any workflow of its own.
    if (a.expired || a.workflow_run.head_repository_id !== a.workflow_run.repository_id) continue;
    const run = api(`repos/${repo}/actions/runs/${a.workflow_run.id}`);
    if (run.path === ".github/workflows/ci.yml" && run.conclusion === "success") return run.html_url;
  }
  return null;
}

if (isInvokedDirectly(process.argv[1], import.meta.url)) {
  let run = null;
  try {
    const before = process.argv[2];
    if (before) execFileSync("git", ["diff", "--quiet", before, "HEAD", "--", ...DEPENDENCIES]);
    const tree = execFileSync("git", ["rev-parse", "HEAD^{tree}"], { encoding: "utf8" }).trim();
    run = passedInFull(tree, process.env.GITHUB_REPOSITORY ?? "", (route) => JSON.parse(execFileSync("gh", ["api", route], { encoding: "utf8" })));
    console.error(run ? `This tree already passed in full: ${run}` : "No run passed this tree in full.");
  } catch (err) {
    console.error(`Could not ask whether this tree passed, so it runs: ${err.message}`);
  }
  process.exitCode = run ? 0 : 1;
}
