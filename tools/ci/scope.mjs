/**
 * Which jobs a change runs, for ci.yml's scope job: `node tools/ci/scope.mjs <base>` prints a
 * `jobs=` line (scopeOf.mjs's table, as JSON) for `$GITHUB_OUTPUT`; with no base it runs everything,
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
import { JOBS, partsOf, scopeOf } from "./scopeOf.mjs";

/** From `base` itself, not the merge base: a push's `before` is the commit it replaced. */
export const SCOPE_CHANGES = Object.freeze({ range: "..", worktree: false, untracked: false });

/** @param {boolean} runs @returns {Record<string, boolean>} */
const every = (runs) => Object.fromEntries(JOBS.map((job) => [job, runs]));

/**
 * @param {string} base
 * @returns {{ jobs: Record<string, boolean>, compile: boolean }}
 */
export function scopeAt(base, at = git()) {
  try {
    const changed = changedFiles(at, { ...SCOPE_CHANGES, base });
    process.stderr.write(`Changed files:\n${changed.join("\n")}\n`);
    const show = (/** @type {string} */ rev, /** @type {string} */ f) => at(["show", `${rev}:${f}`]);
    const shown = (/** @type {string} */ rev, /** @type {string} */ f) => {
      try {
        return show(rev, f);
      } catch {
        return null;
      }
    };
    const before = changed.includes("package.json") ? show(base, "package.json") : "";
    const named = partsOf(changed, (f) => shown(base, f), (f) => shown("HEAD", f));
    return { jobs: scopeOf(named), compile: needsNative(changed, before, readFileSync("package.json", "utf8"), patchReader(show, base)) };
  } catch (err) {
    process.stderr.write(`No change set from ${base} — running everything: ${err?.message ?? err}\n`);
    return { jobs: every(true), compile: true };
  }
}

/** @param {string[]} argv @returns {string} the `$GITHUB_OUTPUT` line */
export function output(argv, at = git()) {
  if (argv[0] === "--nothing") return `jobs=${JSON.stringify(every(false))}`;
  const native = argv[0] === "--native";
  const base = argv[native ? 1 : 0];
  // No base is a dispatch or the schedule, and each asks for everything.
  const { jobs, compile } = base ? scopeAt(base, at) : { jobs: every(true), compile: true };
  if (native) return `native=${compile}`;
  if (argv.includes("--browser-only")) for (const job of JOBS) if (job !== "browser") jobs[job] = false;
  return `jobs=${JSON.stringify(jobs)}`;
}

if (isInvokedDirectly(process.argv[1], import.meta.url)) console.log(output(process.argv.slice(2)));
