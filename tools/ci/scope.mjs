/**
 * Which jobs a change runs, for ci.yml's scope job: `node tools/ci/scope.mjs <base>` prints a
 * `jobs=` line (scopeOf.mjs's JOBS, as JSON) for `$GITHUB_OUTPUT`; with no base it runs everything,
 * and `--browser-only` after the base keeps the browser suite alone. `--nothing` runs none, for a
 * tree that already passed (tools/ci/full-green.mjs). `--native <base>` prints
 * native.yml's `native=` line instead. It runs before any `npm ci`, so it imports
 * only `node:` modules and repository files that do the same. The decision itself is
 * tools/ci/scopeOf.mjs's.
 */
import { readFileSync } from "node:fs";
import { isInvokedDirectly } from "../../scripts/lib/entry.mjs";
import { changedFiles, git } from "../../scripts/lib/cli.mjs";
import { needsNative, patchReader } from "./nativeScope.mjs";
import { JOBS, jobsOf, scopeOf } from "./scopeOf.mjs";

export { ASSERTED_PROSE, JOBS, jobsOf, PROSE, scopeOf } from "./scopeOf.mjs";

/** From `base` itself, not the merge base: a push's `before` is the commit it replaced. */
export const SCOPE_CHANGES = Object.freeze({ range: "..", worktree: false, untracked: false });

const EVERYTHING = { app: true, served: true, screens: true, scans: true, native: true };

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

/** @param {string[]} argv @returns {string} the `$GITHUB_OUTPUT` line */
export function output(argv, at = git()) {
  if (argv[0] === "--nothing") return `jobs=${JSON.stringify(Object.fromEntries(Object.keys(JOBS).map((job) => [job, false])))}`;
  const native = argv[0] === "--native";
  const base = argv[native ? 1 : 0];
  // No base is a dispatch or the schedule, and each asks for everything.
  const scope = base ? scopeAt(base, at) : EVERYTHING;
  if (native) return `native=${scope.native}`;
  const jobs = jobsOf(scope);
  if (argv.includes("--browser-only")) for (const job of Object.keys(jobs)) if (job !== "browser") jobs[job] = false;
  return `jobs=${JSON.stringify(jobs)}`;
}

if (isInvokedDirectly(process.argv[1], import.meta.url)) console.log(output(process.argv.slice(2)));
