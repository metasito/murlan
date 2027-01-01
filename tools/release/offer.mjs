// The nightly offer of a release, and what any job asks before it acts on the owner's approval
// (docs/operations/HOSTING.md § The nightly offer).
//
//   offer.mjs offer      starts a Release run of main's newest image, which waits for approval
//   offer.mjs approved   fails unless a reviewer of `production` approved this workflow run
//   offer.mjs alone      fails while another run is releasing the game
import { scopeOf } from "../ci/scopeOf.mjs";
import { isInvokedDirectly } from "../../scripts/lib/entry.mjs";
import { gh, git, REPO } from "../../scripts/lib/cli.mjs";
import { contains, image, IMAGE } from "./release.mjs";

const ENVIRONMENT = "production";
const MAX_LINES = 150;
const OFFERED = ", offered";
/** release.yml's `run-name` of an offered run. */
export const titleOf = (revision) => `Release game (${revision}) of main${OFFERED}`;

/** Without a required reviewer GitHub runs the job at once. */
export const asksApproval = (environment) =>
  (environment?.protection_rules ?? []).some((rule) => rule.type === "required_reviewers" && rule.reviewers?.length > 0);

/** GitHub's own record of who approved the run: a job that no one was asked about has none. */
export const wasApproved = (reviews) =>
  Array.isArray(reviews) && reviews.some((review) => review.state === "approved" && (review.environments ?? []).some((e) => e.name === ENVIRONMENT));

/** What to do with the offers still waiting, and whether to make one. */
export function plan({ live, next, files, waiting }) {
  const wanted = live !== next && files.some((file) => ["Dockerfile", ".dockerignore"].includes(file) || scopeOf([file]).build);
  const offers = waiting.filter((run) => run.displayTitle.endsWith(OFFERED));
  const kept = wanted ? offers.find((run) => run.displayTitle === titleOf(next)) : undefined;
  return { cancel: offers.filter((run) => run !== kept).map((run) => run.databaseId), start: wanted && !kept };
}

/** One line a change. A merge commit's subject names only its branch; its body starts with the pull request's title. */
export function notesOf(log) {
  const lines = log.split("\x01").map((entry) => entry.trim()).filter(Boolean).map((entry) => {
    const [subject, body = ""] = entry.split("\x00");
    const pull = /^Merge pull request (#\d+)/.exec(subject)?.[1];
    const title = body.trim().split("\n")[0];
    return `- ${pull && title ? `${title} (${pull})` : subject}`;
  });
  return [...lines.slice(0, MAX_LINES), ...(lines.length > MAX_LINES ? [`- and ${lines.length - MAX_LINES} more`] : [])].join("\n");
}

const json = (args) => JSON.parse(gh(args));
const othersInProgress = () =>
  json(["api", `repos/${REPO}/actions/workflows/release.yml/runs?status=in_progress&per_page=100`]).workflow_runs.filter((run) => String(run.id) !== process.env.GITHUB_RUN_ID);

function offer() {
  if (!asksApproval(json(["api", `repos/${REPO}/environments/${ENVIRONMENT}`]))) {
    throw new Error(`the ${ENVIRONMENT} environment has no required reviewer, so a release would not wait for anyone (docs/operations/HOSTING.md § Settings, once)`);
  }
  const live = image(`${IMAGE}:live`).revision;
  const next = image(`${IMAGE}:latest`).revision;
  if (!contains(next, live)) throw new Error(`main's ${next} does not contain the live ${live}: bring the release branch back first (docs/operations/HOSTING.md § A release branch)`);
  const range = `${live}..${next}`;
  const waiting = json(["run", "list", "--workflow", "release.yml", "--status", "waiting", "--limit", "100", "--json", "databaseId,displayTitle"]);
  const { cancel, start } = plan({ live, next, files: git().lines(["diff", "--name-only", live, next]), waiting });
  const notes = notesOf(git()(["log", "--first-parent", "--format=%s%x00%b%x01", range]));
  console.log(`live ${live}\nnewest ${next}\n${notes || "nothing unreleased"}`);
  for (const id of cancel) gh(["run", "cancel", String(id)]);
  if (start) gh(["workflow", "run", "release.yml", "--ref", "main", "-f", "what=game", "-f", `version=${next}`, "-f", `offer=Not released yet, since ${live}:\n\n${notes}`]);
  console.log(start ? "offered: it waits for approval" : "no new offer");
}

function approved() {
  if (!wasApproved(json(["api", `repos/${REPO}/actions/runs/${process.env.GITHUB_RUN_ID}/approvals`]))) {
    throw new Error(`nobody approved this run: the ${ENVIRONMENT} environment needs a required reviewer (docs/operations/HOSTING.md § Settings, once)`);
  }
}

/** An offer waits outside the `release` concurrency group, which it would hold for days against a rollback. */
function alone() {
  for (const run of othersInProgress()) {
    const { jobs } = json(["api", `repos/${REPO}/actions/runs/${run.id}/jobs`]);
    if (jobs.some((job) => job.name === "Release" && job.status === "in_progress")) throw new Error(`another release is running, start this one again after it: ${run.html_url}`);
  }
}

if (isInvokedDirectly(process.argv[1], import.meta.url)) {
  try {
    const command = { offer, approved, alone }[process.argv[2]];
    if (!command) throw new Error("usage: offer.mjs offer|approved|alone");
    command();
  } catch (error) {
    console.error(`::error::${error.message}`);
    process.exit(1);
  }
}
