/**
 * Which jobs a change runs, for ci.yml's scope job: `node tools/ci/scope.mjs <base>` prints a
 * `jobs=` line (scopeOf.mjs's JOBS, as JSON) and a `native=` line for `$GITHUB_OUTPUT`; with no
 * base it runs everything, and `--none` runs nothing. `native=` is false too once this pull request
 * passed both compiles on the same native inputs (tools/ci/scopeProven.mjs). It runs before any `npm ci`, so it imports
 * only `node:` modules and repository files that do the same. The decision itself is
 * tools/ci/scopeOf.mjs's.
 */
import { readFileSync } from "node:fs";
import { isInvokedDirectly } from "../../scripts/lib/entry.mjs";
import { changedFiles, gh, git } from "../loop/cli.mjs";
import { needsNative, patchReader } from "./nativeScope.mjs";
import { jobsOf, scopeOf } from "./scopeOf.mjs";
import { provenHead } from "./scopeProven.mjs";

export { ASSERTED_PROSE, HARNESS, JOBS, jobsOf, PROSE, QUEUE_LOOP_TESTS, scopeOf } from "./scopeOf.mjs";

/** From `base` itself, not the merge base: a push's `before` is the commit it replaced. */
export const SCOPE_CHANGES = Object.freeze({ range: "..", worktree: false, untracked: false });

const EVERYTHING = { app: true, harness: true, scans: true, native: true };

/** @param {string} base */
export function scopeAt(base, at = git()) {
  try {
    const changed = changedFiles(at, { ...SCOPE_CHANGES, base });
    process.stderr.write(`Changed files:\n${changed.join("\n")}\n`);
    const before = changed.includes("package.json") ? at(["show", `${base}:package.json`]) : "";
    const readPatch = patchReader((rev, f) => at(["show", `${rev}:${f}`]), base);
    return { ...scopeOf(changed), native: needsNative(changed, before, readFileSync("package.json", "utf8"), readPatch) };
  } catch (err) {
    process.stderr.write(`No change set from ${base} — running everything: ${err?.message ?? err}\n`);
    return EVERYTHING;
  }
}

/**
 * Whether the pull request this run is for already passed both device compiles on these native inputs.
 * @param {Record<string, string | undefined>} env
 */
export function compilesProven(env, at = git(), hub = gh) {
  if (env.GITHUB_EVENT_NAME !== "pull_request") return false;
  try {
    const event = JSON.parse(readFileSync(env.GITHUB_EVENT_PATH ?? "", "utf8"));
    const proven = provenHead(event.pull_request, event.repository.full_name, at, hub);
    process.stderr.write(proven ? `Both device compiles passed at ${proven}, and nothing native differs since — not repeating them.\n` : "No earlier head of this pull request proves the device compiles.\n");
    return proven !== null;
  } catch (err) {
    process.stderr.write(`Whether the device compiles are proven is unknown — compiling: ${err?.message ?? err}\n`);
    return false;
  }
}

/** @param {string | undefined} arg @returns {string[]} the `$GITHUB_OUTPUT` lines */
export function outputs(arg, at = git(), proven = () => compilesProven(process.env, at)) {
  // A run with no base is a dispatch or the schedule, and each asks for the device builds itself.
  const { native, ...scope } =
    arg === "--none" ? { app: false, harness: false, scans: false, native: false } : arg ? scopeAt(arg, at) : { ...EVERYTHING, native: false };
  return [`jobs=${JSON.stringify(jobsOf(scope))}`, `native=${native && !proven()}`];
}

if (isInvokedDirectly(process.argv[1], import.meta.url)) for (const line of outputs(process.argv[2])) console.log(line);
