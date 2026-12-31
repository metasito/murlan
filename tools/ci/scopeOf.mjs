/**
 * What a change runs, as one table from folder to jobs. Everything that asks reads it here: ci.yml's
 * scope job (scope.mjs), the browser specs a pull request runs (pullRequestSpecs.mjs), native.yml
 * (nativeScope.mjs) and CI gate's verdict (test-verdict.mjs). tests/tooling/ciScope.test.ts holds it
 * to what each job really reads, so a file in a folder that skips a job reading it is red.
 *
 * It imports nothing: the scope job runs it before any `npm ci`, on the runner's own Node.
 */

/** The jobs of ci.yml the scope gates. `verify` is in no row: it runs on every change, since its scans read every tracked file. */
export const JOBS = Object.freeze(["verify", "native", "lint", "browser", "build"]);

/** What a path in no row runs: the app, and anything new. */
export const EVERYTHING = "native lint browser build";

export const WORKFLOW = ".github/workflows/ci.yml";

/**
 * The first row that matches a path decides. A pattern is a path from the root, a folder when it ends in `/`;
 * `*` stays inside one name, and a pattern that starts with it matches in any folder. `browser` alone runs every spec on a pull request;
 * after a colon are the ones it runs instead: `smoke` and `server` (pullRequestSpecs.mjs), `itself`, or
 * a spec's name. `compile` is native.yml, after the merge.
 * @type {readonly (readonly [pattern: string, jobs: string])[]}
 */
export const TABLE = Object.freeze([
  // ci.yml counts by the jobs whose steps changed (`partsOf`).
  [`${WORKFLOW}#native`, "native"],
  [`${WORKFLOW}#lint`, "lint"],
  [`${WORKFLOW}#browser`, "browser:smoke"],
  [`${WORKFLOW}#build`, "build"],
  // The secret scan exports the shards' web bundle, and the report is made of what they upload.
  [`${WORKFLOW}#secrets`, "browser:smoke"],
  [`${WORKFLOW}#browser-report`, "browser:smoke"],
  // The scope job's steps run on every change, but what it hands the shard matrix is read only where shards run.
  [`${WORKFLOW}#scope`, "browser:smoke"],
  // These run on every change, so their own steps are always exercised.
  [`${WORKFLOW}#verify`, ""],
  [`${WORKFLOW}#ci-gate`, ""],
  [`${WORKFLOW}#comments`, ""],
  // A job with no row of its own is new.
  [`${WORKFLOW}#*`, EVERYTHING],
  [WORKFLOW, "native lint browser:smoke build"],
  [".github/workflows/native.yml", "compile"],
  [".github/actions/install/", "native lint browser:smoke build"],
  [".github/actions/upload/", "native browser:smoke"],
  [".github/actions/ios-app/", "compile"],
  [".github/", ""],

  // Words, pictures of the app elsewhere, and the agents' settings.
  ["legal/", "build"],
  ["*.md", ""],
  ["docs/", ""],
  ["store/", ""],
  ["website/", ""],
  [".claude/", ""],
  [".githooks/", ""],
  [".impeccable/", ""],
  [".maestro/", "browser:smokeFlowCopy.spec.ts"],

  // The machine and the release contract.
  ["infra/", "lint"],
  ["deploy/runtime.json", "lint browser:smoke build"],
  ["deploy/", "lint"],

  // The server: no native test imports it, and it moves no pixel.
  ["server/", "lint browser:server build"],
  ["migrations/", "lint browser:server build"],

  ["tests/native/", "native lint"],
  // The shard budgets are this file's times (tools/suites/browser/e2e-budget.mjs).
  ["tests/e2e/timings.json", "browser:smoke"],
  ["tests/e2e/*.nightly.spec.ts", "lint"],
  ["tests/e2e/webPerf.spec.ts", "lint"],
  // A native test holds this spec to its threshold (tests/native/tableTextContrast.test.tsx).
  ["tests/e2e/seatNameContrast.spec.ts", "native lint browser:itself"],
  ["tests/e2e/*.spec.ts", "lint browser:itself"],
  ["tests/e2e/", "lint browser"],
  ["tests/support/", "native lint browser"],
  ["tests/", "lint"],

  // What splits the specs into the shards' matrix: its unit tests cannot see the matrix run.
  ["tools/ci/e2e-shard.mjs", "lint browser:smoke"],
  ["tools/ci/pullRequestSpecs.mjs", "lint browser:smoke"],
  // Only one spec reads the ledger, and it is not a smoke one.
  ["tools/suites/browser/pictureDebt.json", "lint browser:sharpArrives.spec.ts"],
  ["tools/suites/browser/", "lint browser:smoke"],
  ["tools/suites/native/", "native lint"],
  ["tools/suites/", "native lint browser:smoke"],
  // Run by the iOS compile, over what it resolved.
  ["tools/ci/easPods.rb", "compile"],
  ["tools/", "lint"],

  ["scripts/postinstall.mjs", EVERYTHING],
  ["scripts/health.mjs", "lint build"],
  ["scripts/metro/", EVERYTHING],
  // The two helpers in scripts/lib/ the app's own jobs load; the rest serve the tools.
  ["scripts/lib/entry.mjs", EVERYTHING],
  ["scripts/lib/proc.mjs", "lint browser"],
  // The build's proof too: which flags a bundle was built with.
  ["scripts/dev/e2eBuildMark.mjs", "lint browser build"],
  ["scripts/dev/", "lint browser"],
  ["scripts/build/", "lint build"],
  ["scripts/bench/", "native lint"],
  ["scripts/", "lint"],

  // The app, where a folder does not say it all.
  ["modules/*/ios/", "compile"],
  ["modules/*/android/", "compile"],
  ["modules/", `${EVERYTHING} compile`],
  ["plugins/", `${EVERYTHING} compile`],
  ["app.json", `${EVERYTHING} compile`],
  ["app.config.js", `${EVERYTHING} compile`],
  ["app.config.ts", `${EVERYTHING} compile`],
  ["google-services.json", `${EVERYTHING} compile`],
  ["assets/fonts/SpecialGothic_*.ttf", `${EVERYTHING} compile`],
  ["eas.json", "native lint compile"],
  // What no component imports and no screen is made of.
  ["lib/game/autoMove.ts", "native lint browser:smoke build"],
  ["lib/game/bot.ts", "native lint browser:smoke build"],
  ["lib/game/matchFlow.ts", "native lint browser:smoke build"],
  ["lib/game/simulate.ts", "native lint browser:smoke build"],

  ["config/", "native lint"],
  ["jest.config.js", "native lint"],
  ["eslint.config.js", "lint"],
  ["fingerprint.config.js", "lint"],
  [".squawk.toml", "lint"],
  ["Dockerfile", ""],
  [".dockerignore", ""],
  [".easignore", ""],
  [".gitignore", ""],
  [".gitleaks.toml", ""],
  [".mcp.json", ""],
  ["skills-lock.json", ""],
]);

/** @param {string} pattern */
function matcher(pattern) {
  const glob = pattern.split("*").map((s) => s.replace(/[.+?^${}()|[\]\\]/g, "\\$&")).join("[^/]*");
  const re = new RegExp(`${pattern.startsWith("*") ? "(^|/)" : "^"}${glob}${pattern.endsWith("/") ? "" : "$"}`);
  return (/** @type {string} */ file) => re.test(file);
}

const rows = TABLE.map(([pattern, jobs]) => ({ matches: matcher(pattern), jobs: jobs.split(" ").filter(Boolean) }));

/** @param {string} file @returns {string[]} the row's words, `browser:smoke` among them */
const rowOf = (file) => (rows.find((r) => r.matches(file))?.jobs ?? EVERYTHING.split(" "));

/** Whether `file` alone runs `job`: one of JOBS, or `compile`. @param {string} file @param {string} job */
export const reaches = (file, job) => job === "verify" || rowOf(file).some((word) => word === job || word.startsWith(`${job}:`));

/** The specs `file` asks a pull request for: `all`, `smoke`, `server`, `itself` or a spec's name; null for none. @param {string} file */
export function specsOf(file) {
  const word = rowOf(file).find((w) => /^browser(:|$)/.test(w));
  return word === undefined ? null : word.slice("browser:".length) || "all";
}

/**
 * The jobs a change runs; no change at all is a question nobody could answer, and runs them all.
 * @param {string[]} changed
 * @returns {Record<string, boolean>}
 */
export const scopeOf = (changed) => Object.fromEntries(JOBS.map((job) => [job, changed.length === 0 || changed.some((f) => reaches(f, job))]));

/** A workflow's text by job, `""` holding what stands outside them. Whole-line comments change no run. @param {string} text */
function sections(text) {
  /** @type {Map<string, string>} */
  const out = new Map([["", ""]]);
  let [inJobs, name] = [false, ""];
  for (const line of text.split(/\r?\n/)) {
    if (/^\s*(#|$)/.test(line)) continue;
    if (/^\S/.test(line)) [inJobs, name] = [/^jobs:/.test(line), ""];
    else if (inJobs && /^ {2}\S/.test(line)) name = line.trim().replace(/:.*$/, "").replace(/^(["'])(.*)\1$/, "$2");
    out.set(name, `${out.get(name) ?? ""}${line}\n`);
  }
  return out;
}

/** The jobs of ci.yml whose own text moved; null when what stands above the jobs did, which reaches each of them. @param {string} before @param {string} after */
function jobsMoved(before, after) {
  const [was, is] = [sections(before), sections(after)];
  const moved = [...new Set([...was.keys(), ...is.keys()])].filter((job) => was.get(job) !== is.get(job));
  if (moved.includes("")) return null;
  return moved.length ? moved : ["comments"];
}

/**
 * `changed` with ci.yml named by the jobs that moved: `ci.yml#browser`. A side that cannot be read, or a
 * change to what all jobs share, leaves the bare path, which runs everything.
 * @param {string[]} changed
 * @param {(file: string) => string | null} before a file at the base
 * @param {(file: string) => string | null} after a file at the head
 */
export const partsOf = (changed, before, after) =>
  changed.flatMap((file) => {
    if (file !== WORKFLOW) return [file];
    const [was, is] = [before(file), after(file)];
    const parts = was === null || is === null ? null : jobsMoved(was, is);
    return parts ? parts.map((part) => `${file}#${part}`) : [file];
  });
