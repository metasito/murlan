// Which spec files each browser shard runs: `node tools/ci/e2e-shard.mjs plan <base> [timings.json…]`
// prints ci.yml's matrix. Playwright's own `--shard` splits by test *count*
// (playwright.dev/docs/test-sharding), and this suite's tests range from under a second to
// ninety-four, so the split is by measured duration instead, longest file first into whichever shard
// is lightest. A file nothing measured still gets placed, so a new spec never silently runs nowhere.

import { execFileSync } from "node:child_process";
import { appendFileSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { isInvokedDirectly } from "../../scripts/lib/entry.mjs";
import { prSpec } from "../../tests/e2e/tiers.mjs";
import { pullRequestSpecs } from "./pullRequestSpecs.mjs";
import { partsOf } from "./scopeOf.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const E2E_DIR = path.join(here, "..", "..", "tests", "e2e");
export const TIMINGS = path.join(E2E_DIR, "timings.json");

/**
 * What to assume a spec costs when nothing has measured it. Deliberately well
 * above this suite's median: a new spec is placed pessimistically, so the worst
 * an unmeasured file does is finish early.
 */
export const UNMEASURED_SECONDS = 60;

/** A pull request's ci.yml wall clock, first job to last: the owner's, docs/agents/RULES.md rule 46. */
export const TARGET_RUN_SECONDS = 300;
/** Median of green runs 51464418736, 51550383373, 51695006762 and 51760341022: first job to first shard, last shard to the gate's end; 69 to 108 s. */
const AROUND_SHARDS_SECONDS = 86;
/** Same runs, median of each one's median of 17: a shard's wall clock less its specs — install, browser, bundle, boot, upload; 53 to 103 s. */
const SHARD_OVERHEAD_SECONDS = 83;
/** Run 37792764075: the slowest shard's specs against the mean shard's, 1.32. */
const SHARD_NOISE = 1.32;
/**
 * Main's whole suite, in about seven minutes. GitHub documents 20 jobs at once for the account, and with 26 shards a
 * second run queued 2 to 4 minutes (docs/research/2026-12-30-delivery-speed.md): main must leave pull requests room.
 */
export const MAX_SHARDS = 12;

/**
 * What Playwright runs from `dir` on main: a recursive walk kept to `prSpec`, as paths
 * relative to `dir` — the form timings.json keys take.
 * @returns {string[]}
 */
export function specFilesIn(dir = E2E_DIR) {
  return readdirSync(dir, { recursive: true })
    .map((name) => String(name).split(path.sep).join("/"))
    .filter(prSpec)
    .sort();
}

/** @returns {Record<string, number>} */
export function readTimings(file = TIMINGS) {
  return JSON.parse(readFileSync(file, "utf8"));
}

/**
 * Longest-processing-time first: the standard greedy for this, and within a
 * third of optimal in the worst case. Ties break on the name so that two runs
 * of the same suite always produce the same split.
 *
 * @param {string[]} files
 * @param {Record<string, number>} timings
 * @param {number} total
 * @returns {{ files: string[], seconds: number }[]}
 */
export function assignShards(files, timings, total) {
  if (!Number.isInteger(total) || total < 1) {
    throw new Error(`shard count must be a positive integer, got ${total}`);
  }
  const shards = Array.from({ length: total }, () => ({
    /** @type {string[]} */ files: [],
    seconds: 0,
  }));
  const weighted = files
    .map((file) => ({ file, seconds: timings[file] ?? UNMEASURED_SECONDS }))
    .sort((a, b) => b.seconds - a.seconds || a.file.localeCompare(b.file));

  for (const { file, seconds } of weighted) {
    const lightest = shards.reduce((a, b) => (b.seconds < a.seconds ? b : a));
    lightest.files.push(file);
    lightest.seconds += seconds;
  }
  return shards.map((s) => ({ files: s.files.sort(), seconds: Math.round(s.seconds) }));
}

/**
 * Several runs as one: each spec at the median of the runs that measured it. The latest run alone
 * is one sample of specs whose own time swings 26–93 s, and it moved whole
 * shards by a minute (docs/research/2026-09-25-ci-speed.md § Shard balance).
 * @param {Record<string, number>[]} runs
 * @returns {Record<string, number>}
 */
export function medianTimings(runs) {
  /** @type {Record<string, number[]>} */
  const samples = {};
  for (const run of runs) for (const [file, s] of Object.entries(run)) (samples[file] ??= []).push(s);
  return Object.fromEntries(
    Object.entries(samples).map(([file, list]) => {
      const sorted = list.sort((a, b) => a - b);
      const mid = sorted.length >> 1;
      return [file, sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2];
    })
  );
}

/**
 * As many shards as it takes for `files` to fit the target, overhead and all, up to `MAX_SHARDS`.
 * @param {string[]} files
 * @param {Record<string, number>} timings
 */
export function shardsFor(files, timings) {
  if (!files.length) throw new Error("no spec to split: the listing found none");
  const total = files.reduce((sum, f) => sum + (timings[f] ?? UNMEASURED_SECONDS), 0);
  const budget = (TARGET_RUN_SECONDS - AROUND_SHARDS_SECONDS - SHARD_OVERHEAD_SECONDS) / SHARD_NOISE;
  return Math.min(MAX_SHARDS, files.length, Math.ceil(total / budget) || 1);
}

/**
 * ci.yml's matrix. Full paths, not bare names: Playwright reads each argument as a regular
 * expression against the file path, and `offline.spec.ts` ends two other specs' names.
 * @param {string[]} files
 * @param {Record<string, number>} timings
 */
export const matrixOf = (files, timings) =>
  assignShards(files, timings, shardsFor(files, timings)).map((s, i) => ({ shard: i + 1, specs: s.files.map((f) => `tests/e2e/${f}`).join(" ") }));

if (isInvokedDirectly(process.argv[1], import.meta.url)) {
  const [command, base, ...runs] = process.argv.slice(2);
  if (command !== "plan" || base === undefined) throw new Error("usage: node tools/ci/e2e-shard.mjs plan <base, or an empty string for every spec> [timings.json…]");
  const timings = { ...readTimings(), ...medianTimings(runs.map(readTimings)) };
  const all = specFilesIn();
  const git = (/** @type {string[]} */ ...args) => execFileSync("git", args, { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  // `-z`, as the verdict lists the change (tools/ci/test-verdict.mjs), so both pick the same specs.
  const at = (/** @type {string} */ rev) => (/** @type {string} */ file) => (git("ls-tree", "--name-only", rev, "--", file).trim() ? git("show", `${rev}:${file}`) : null);
  const changed = () => partsOf(git("diff", "--no-renames", "--name-only", "-z", base, "HEAD").split("\0").filter(Boolean), at(base), at("HEAD"));
  const files = base ? pullRequestSpecs(all, changed()) : all;
  const shards = matrixOf(files, timings);
  const out = `shards=${JSON.stringify(shards)}\nshard-count=${shards.length}\nall-specs=${files.length === all.length}\ntimings=${JSON.stringify(timings)}\n`;
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, out);
  process.stdout.write(`${files.length} of ${all.length} specs\n${out}`);
}
