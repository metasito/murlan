/**
 * Whether this pull request's device compiles would only repeat ones that passed on it, for
 * `scope.mjs`, which runs before any `npm ci`: only `node:` imports and files that do the same.
 * Every doubt compiles.
 */
import { needsNative } from "./nativeScope.mjs";

/** ci.yml's names for the two compiles (tests/tooling/scopeProven.test.ts). */
export const COMPILES = Object.freeze(["Android compiles", "iOS compiles"]);

/** What a compile also depends on that alone asks for none: the lockfile's versions, the jobs' own steps, and what prebuild and the bundler read. */
const REPEATS = /^(package-lock\.json|\.npmrc|\.node-version|\.github\/workflows\/ci\.yml|\.github\/actions\/install\/.+|tools\/ci\/pin-ndk\.sh|scripts\/(e2eBuildMark|postinstall)\.mjs|scripts\/metro\/.+|(metro|babel)\.config\.js|assets\/images\/.+)$/;

const MOVED = "query($owner:String!,$name:String!,$pr:Int!){repository(owner:$owner,name:$name){pullRequest(number:$pr){timelineItems(first:1,itemTypes:[BASE_REF_CHANGED_EVENT,AUTOMATIC_BASE_CHANGE_SUCCEEDED_EVENT,BASE_REF_FORCE_PUSHED_EVENT]){nodes{__typename}}}}}";

/**
 * The last head of the pull request both compiles passed on, when nothing native differs since; else null.
 * @param {{ number: number, created_at: string, head: { sha: string, ref: string } }} pr the event's pull request; HEAD is its merge commit
 * @param {string} repo `owner/name`
 * @param {ReturnType<typeof import("../loop/cli.mjs").git>} at
 * @param {(args: string[]) => string} hub `gh`
 * @returns {string | null}
 */
export function provenHead(pr, repo, at, hub) {
  const api = (/** @type {string} */ path) => JSON.parse(hub(["api", `repos/${repo}/actions/${path}`]));
  const native = (/** @type {string} */ from, /** @type {string} */ to) => {
    const changed = at(["diff", "--name-only", "--no-renames", "-z", from, to]).split("\0").filter(Boolean);
    const pkg = (/** @type {string} */ rev) => (changed.includes("package.json") ? at(["show", `${rev}:package.json`]) : "");
    return changed.some((f) => REPEATS.test(f)) || needsNative(changed, pkg(from), pkg(to));
  };

  if (at.text(["rev-parse", "HEAD^2"]) !== pr.head.sha) return null;
  const { workflow_runs: runs } = api(`workflows/ci.yml/runs?event=pull_request&branch=${encodeURIComponent(pr.head.ref)}&per_page=30`);
  const proven = runs
    // `pull_requests` is live, not historical: an earlier PR's runs on a reused branch list this one, so age decides.
    .filter((/** @type {any} */ run) => run.pull_requests.length === 1 && run.pull_requests[0].number === pr.number && Date.parse(run.created_at) >= Date.parse(pr.created_at))
    .find((/** @type {any} */ run) => {
      const { jobs } = api(`runs/${run.id}/jobs?per_page=100`);
      return COMPILES.every((name) => jobs.some((/** @type {any} */ j) => j.name === name && j.conclusion === "success"));
    })?.head_sha;
  if (!proven) return null;

  // Throws, so compiles, when a rebase or force-push left the proven head behind.
  at(["merge-base", "--is-ancestor", proven, "HEAD^2"]);
  if (native(proven, "HEAD")) return null;
  // The compiled tree was the head merged into the base of its day: a base that moved in a native
  // input and back, or was swapped for another branch, leaves no trace in the diff above.
  const [owner, name] = repo.split("/");
  const moved = JSON.parse(hub(["api", "graphql", "-f", `query=${MOVED}`, "-f", `owner=${owner}`, "-f", `name=${name}`, "-F", `pr=${pr.number}`]));
  if (moved.data.repository.pullRequest.timelineItems.nodes.length !== 0) return null;
  const steps = at.lines(["rev-list", "--first-parent", `${proven}..HEAD^1`]);
  return steps.some((c) => native(`${c}^1`, c)) ? null : proven;
}
