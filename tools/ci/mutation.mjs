// The mutation run's decisions (.github/workflows/mutation.yml): which shards to run, what each may
// reuse, whether one measured anything, and what the tracker is told about them.
//
//   node tools/ci/mutation.mjs shards                      → the matrix, as JSON
//   MUTATE=<ranges> node tools/ci/mutation.mjs baseline <results.json> <out.json> <hints.json>
//                                                          → the last run's results this shard may reuse, and
//                                                            what they say of the mutants it must rerun
//   MUTATE=<ranges> node tools/ci/mutation.mjs measured <mutation.json>
//                                                          → exits 1 when one of the ranges had no mutant tested
//   MUTATION_SHARDS=<matrix> node tools/ci/mutation.mjs merge <dir> <out.json>
//                                                          → every shard's results as one, for the next run
//   MUTATION_SHARDS=<matrix> node tools/ci/mutation.mjs report <dir> <out.md> [run url]
//                                                          → exits 3 when a range measured nothing, 1 when they all did
import { createHash } from "node:crypto";
import { existsSync, globSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { isInvokedDirectly } from "../../scripts/lib/entry.mjs";
import { MUTATE } from "../../config/stryker.config.mjs";

const repoRoot = path.resolve(import.meta.dirname, "..", "..");
const DETECTED = ["Killed", "Timeout"];
const UNDETECTED = ["Survived", "NoCoverage"];
const COMMENT_LIMIT = 60000;
const CONTINUED = "**Survivors, continued:**";

/** The most mutants one range of a file holds: small enough that the ranges spread evenly over the shards. */
export const RANGE_MUTANTS = 150;

/**
 * Where the database-backed tests reach (EXTRA_TESTS in config/stryker.config.mjs): each integration file boots the
 * server, which runs every module under it, so a surviving mutant there reruns several server boots and
 * costs several times a unit-tested one. A directory, not a list of files: the tests reach files no list
 * would be kept in step with.
 */
export const DATABASE_BACKED_DIR = "server/game/";
export const SLOW_RANGE_MUTANTS = 40;

/** The most mutants one range of `file` holds. */
export const budgetOf = (file) => (file.startsWith(DATABASE_BACKED_DIR) ? SLOW_RANGE_MUTANTS : RANGE_MUTANTS);

/**
 * How many jobs share the ranges. Each pays for its own setup and initial run of every test, so fewer are
 * cheaper; each must also finish with nothing to reuse inside the job's 120 minutes. Replayed over the cold
 * run 51062897386 with the cheapest tests first, the longest of 20 takes 80 minutes, of 16 takes 92 and of
 * 10 takes 125: estimates, whose worst single range was out by a factor of two.
 */
export const SHARDS = 20;

/**
 * Stryker reuses a result while the mutant and the tests covering it read the same. It cannot see a changed
 * helper, dependency or neighbouring module, so every result is measured afresh once in this many weeks.
 */
export const REFRESH_WEEKS = 4;

const SILENT = { debug() {}, info() {}, warn() {}, error() {}, trace() {}, fatal() {}, isDebugEnabled: () => false, isTraceEnabled: () => false };

/** Line ranges of `lines` holding at most `budget` mutants each, cut only where no mutant spans the cut. */
function rangesOf(lines, spans, budget) {
  const startingAt = new Map();
  const uncuttable = new Set();
  for (const [start, end] of spans) {
    startingAt.set(start, (startingAt.get(start) ?? 0) + 1);
    for (let line = start; line < end; line++) uncuttable.add(line);
  }
  const atoms = [];
  let atom = { start: 1, mutants: 0 };
  for (let line = 1; line <= lines; line++) {
    atom.mutants += startingAt.get(line) ?? 0;
    if (!uncuttable.has(line) || line === lines) {
      atoms.push({ ...atom, end: line });
      atom = { start: line + 1, mutants: 0 };
    }
  }
  const ranges = [];
  for (const next of atoms) {
    const last = ranges.at(-1);
    if (last && (last.mutants + next.mutants <= budget || next.mutants === 0)) Object.assign(last, { end: next.end, mutants: last.mutants + next.mutants });
    else if (last && last.mutants === 0) Object.assign(last, { end: next.end, mutants: next.mutants });
    else ranges.push({ ...next });
  }
  return ranges;
}

/**
 * Every mutated file's lines, cut into ranges by the mutants Stryker places in them. A file with no
 * mutant gets no range: it would report nothing every week.
 */
export async function ranges(root = repoRoot, budget = undefined) {
  const { Instrumenter } = await import("@stryker-mutator/instrumenter");
  const files = MUTATE.flatMap((pattern) => globSync(pattern, { cwd: root }))
    .map((file) => file.split(path.sep).join("/"))
    .sort();
  const sources = files.map((name) => ({ name, mutate: true, content: readFileSync(path.join(root, name), "utf8") }));
  const { mutants } = await new Instrumenter(SILENT).instrument(sources, { plugins: null, excludedMutations: [], ignorers: [] });
  return sources.flatMap(({ name: file, content }) => {
    const spans = mutants.filter((m) => m.fileName === file).map((m) => [m.location.start.line + 1, m.location.end.line + 1]);
    if (spans.length === 0) return [];
    return rangesOf(content.split("\n").length, spans, budget ?? budgetOf(file)).map(({ start, end, mutants: count }) => ({
      file,
      start,
      end,
      mutants: count,
      mutate: `${file}:${start}-${end}`,
    }));
  });
}

/** `all` spread over at most `count` shards, the costliest range first, each to the shard with the least to do. */
export function pack(all, count = SHARDS) {
  const cost = (range) => range.mutants / budgetOf(range.file);
  const packed = Array.from({ length: Math.min(count, all.length) }, () => ({ cost: 0, held: [] }));
  for (const range of [...all].sort((a, b) => cost(b) - cost(a))) {
    const lightest = packed.reduce((least, shard) => (shard.cost < least.cost ? shard : least));
    lightest.cost += cost(range);
    lightest.held.push(range.mutate);
  }
  return packed.map(({ held }, i) => ({ slug: String(i + 1).padStart(2, "0"), mutate: held.join(",") }));
}

/** The ranges a `--mutate` list names. */
function parseMutate(mutate) {
  return mutate.split(",").map((text) => {
    const [, file, start, end] = /^(.+):(\d+)-(\d+)$/.exec(text) ?? [];
    if (!file) throw new Error(`"${text}" is not a file:start-end range`);
    return { text, file, start: Number(start), end: Number(end) };
  });
}

/** The mutants `report` holds inside `range`: Stryker also carries over what the baseline knew of the file's other lines. */
const mutantsIn = (report, { file, start, end }) =>
  (report.files[file]?.mutants ?? []).filter(({ location }) => location.start.line >= start && (location.end ?? location.start).line <= end);

/** Which week of the REFRESH_WEEKS a mutant is measured afresh in: by its text, so moving it does not skip its turn. */
function refreshWeekOf(file, source, m) {
  const text = source.split("\n").slice(m.location.start.line - 1, m.location.end.line).join("\n");
  const hash = createHash("sha256").update([file, m.mutatorName, m.replacement, m.location.start.column, text].join("\0"));
  return hash.digest().readUInt32BE(0) % REFRESH_WEEKS;
}

/** What of the last run's `results` a shard of `mutate` starts from: its own files, less the mutants due afresh in `week`. */
export function baselineFor(results, mutate, week) {
  const own = new Set(parseMutate(mutate).map(({ file }) => file));
  const files = Object.entries(results.files)
    .filter(([file]) => own.has(file))
    .map(([file, held]) => [file, { ...held, mutants: held.mutants.filter((m) => refreshWeekOf(file, held.source, m) !== week % REFRESH_WEEKS) }]);
  return { ...results, files: Object.fromEntries(files) };
}

/** What names a mutant in `file`, by its place there: `location` as a report gives it, counted from 1. */
export const mutantKey = (file, { mutatorName, replacement, location: { start, end } }) =>
  [file, start.line, start.column, end.line, end.column, mutatorName, replacement].join("|");

/**
 * How many lines a mutant of `before` has moved by in `after`, null when that is not certain: its lines and
 * the one on either side must read the same and occur once in each. A copied line is never taken for its original.
 */
function shiftOf({ start, end }, before, after) {
  if (before === after) return 0;
  const block = `\n${before.split("\n").slice(Math.max(0, start.line - 2), end.line + 1).join("\n")}\n`;
  const [from, to] = [before, after].map((source) => {
    const text = `\n${source}\n`;
    const found = text.indexOf(block);
    return found < 0 || text.indexOf(block, found + 1) >= 0 ? null : text.slice(0, found).split("\n").length;
  });
  return from === null || to === null ? null : to - from;
}

/**
 * What the last run's `results` tell strykerTapRunner.mjs about each mutant of a shard of `mutate`, by mutantKey:
 * `killer`, the test file that killed it, to run first; `passed`, for one that survived, the covering files
 * that read the same today, which need not run again. A mutant due afresh in `week` gets no `passed`, so it
 * meets every covering test. `passed` is as sound as Stryker's own reuse and errs one way: a test left out
 * can hide a kill, never make one.
 * @param {(file: string) => string | undefined} sourceOf
 */
export function hintsFor(results, mutate, week, sourceOf) {
  const fileOf = new Map(Object.entries(results.testFiles).flatMap(([file, { tests }]) => tests.map((t) => [t.id, file])));
  /** @type {Record<string, { killer?: string, passed?: string[] }>} */
  const hints = {};
  for (const [file, { mutants: notDue }] of Object.entries(baselineFor(results, mutate, week).files)) {
    const { source, mutants } = results.files[file];
    const today = sourceOf(file);
    if (today === undefined) continue;
    for (const m of mutants) {
      const hint = {};
      if (m.status === "Killed") hint.killer = fileOf.get(m.killedBy?.[0]);
      else if (m.status === "Survived" && notDue.includes(m))
        hint.passed = (m.coveredBy ?? []).map((id) => fileOf.get(id)).filter((test) => test && results.testFiles[test].source === sourceOf(test));
      else continue;
      const by = shiftOf(m.location, source, today);
      if (by === null) continue;
      const { start, end } = m.location;
      hints[mutantKey(file, { ...m, location: { start: { ...start, line: start.line + by }, end: { ...end, line: end.line + by } } })] = hint;
    }
  }
  return hints;
}

/**
 * Every shard's results as one report for the next run to start from, null when there are none. A shard that
 * died before Stryker wrote leaves the baseline it was given, whose sources are the last run's: merged, its
 * results would pass for results of today's tests. So a report counts only when every source in it is
 * `sourceOf`'s, the checkout the shards ran on.
 * @param {{ slug: string, results: any }[]} reports
 * @param {{ slug: string, mutate: string }[]} expected
 * @param {(file: string) => string | undefined} sourceOf
 */
export function merge(reports, expected, sourceOf) {
  let merged = null;
  for (const { slug, results } of reports) {
    const shard = expected.find((s) => s.slug === slug);
    const sources = Object.entries({ ...results.testFiles, ...results.files });
    if (!shard || sources.some(([file, { source }]) => source !== sourceOf(file))) continue;
    merged ??= { ...results, files: {}, testFiles: {} };
    // Stryker numbers the tests per report, so the same number is another test in the next shard's.
    const names = new Map();
    for (const [file, { source, tests }] of Object.entries(results.testFiles)) {
      const kept = (merged.testFiles[file] ??= { source, tests: [] });
      for (const test of tests) {
        const id = `${file} > ${test.name}`;
        names.set(test.id, id);
        if (!kept.tests.some((t) => t.id === id)) kept.tests.push({ ...test, id });
      }
    }
    const named = (ids) => ids?.map((id) => names.get(id) ?? id);
    for (const range of parseMutate(shard.mutate)) {
      const mutants = mutantsIn(results, range).map((m) => ({ ...m, killedBy: named(m.killedBy), coveredBy: named(m.coveredBy) }));
      if (mutants.length === 0) continue;
      (merged.files[range.file] ??= { ...results.files[range.file], mutants: [] }).mutants.push(...mutants);
    }
  }
  return merged;
}

/** The file holding comment `n` (2 and up) of the report written to `out`: `mutation-report.md` → `mutation-report.part-0002.md`. */
export const continuationOf = (out, n) => out.replace(/(\.md)?$/, `.part-${String(n).padStart(4, "0")}$1`);

const oneLine = (text) => {
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.length > 80 ? `${flat.slice(0, 79)}…` : flat;
};
const code = (text) => (text.includes("`") ? `\`\` ${text} \`\`` : `\`${text}\``);

const isTested = (m) => DETECTED.includes(m.status) || m.status === "Survived";

/**
 * The ranges of `mutate` that `report` measured nothing in, each with what it held. Per range, never per
 * shard: a shard's other ranges would hide it. No mutant at all is the same failure: no range starts empty.
 * @param {{ files: Record<string, { mutants: Mutant[] }> }} report
 * @param {string} mutate
 */
export function unmeasured(report, mutate) {
  return parseMutate(mutate).flatMap((range) => {
    const held = mutantsIn(report, range);
    return held.some(isTested) ? [] : [`\`${range.text}\`: ${held.length} mutants, none tested`];
  });
}

/**
 * @typedef {{ mutatorName: string, replacement?: string, status: string, location: { start: { line: number }, end?: { line: number } } }} Mutant
 * @param {{ slug: string, report: { files: Record<string, { mutants: Mutant[] }> } }[]} reports every shard's Stryker JSON report
 * @param {{ slug: string, mutate: string }[]} expected every shard the run started
 * @returns {{ markdown: string, parts: string[], ok: boolean, tested: number }} `parts` is the report cut into comments of at most COMMENT_LIMIT, none of the survivors dropped; `markdown` is the first
 */
export function summarize(reports, expected, runUrl = "") {
  const errors = [];
  /** @type {Record<string, Mutant[]>} */
  const files = {};
  for (const { slug, mutate } of expected) {
    const report = reports.find((r) => r.slug === slug)?.report;
    if (!report) {
      errors.push(`\`${mutate}\`: no report — its shard failed before Stryker wrote one.`);
      continue;
    }
    errors.push(...unmeasured(report, mutate).map((nothing) => `${nothing}.`));
    for (const range of parseMutate(mutate)) (files[range.file] ??= []).push(...mutantsIn(report, range));
  }
  const rows = [];
  const survivors = [];
  let tested = 0;
  for (const file of Object.keys(files).sort()) {
    const count = (statuses) => files[file].filter((m) => statuses.includes(m.status)).length;
    const detected = count(DETECTED);
    const undetected = count(UNDETECTED);
    tested += files[file].filter(isTested).length;
    const score = detected + undetected === 0 ? "—" : `${((100 * detected) / (detected + undetected)).toFixed(1)}%`;
    rows.push(`| \`${file}\` | ${score} | ${count(["Killed"])} | ${count(["Timeout"])} | ${count(["Survived"])} | ${count(["NoCoverage"])} |`);
    for (const m of files[file].filter((m) => UNDETECTED.includes(m.status)).sort((a, b) => a.location.start.line - b.location.start.line)) {
      const unrun = m.status === "NoCoverage" ? " (no test runs it)" : "";
      survivors.push(`- \`${file}:${m.location.start.line}\` ${m.mutatorName} → ${code(oneLine(m.replacement ?? ""))}${unrun}`);
    }
  }
  if (tested === 0) errors.push("No mutant was tested: an error, not a perfect score.");

  const head = [
    `Mutation run${runUrl ? ` ([run](${runUrl}))` : ""}: ${tested} mutants tested, ${survivors.length} undetected.`,
    ...(errors.length ? ["", "**The run failed:**", ...errors.map((e) => `- ${e}`)] : []),
    "",
    "| File | Score | Killed | Timed out | Survived | No coverage |",
    "|---|---|---|---|---|---|",
    ...rows,
    "",
    "**Survivors** — a line whose behaviour no test asserts:",
  ].join("\n");
  const parts = [head];
  let length = head.length;
  for (const line of survivors) {
    if (length + line.length + 1 > COMMENT_LIMIT && length > CONTINUED.length) {
      parts.push(CONTINUED);
      length = CONTINUED.length;
    }
    parts[parts.length - 1] += `\n${line}`;
    length += line.length + 1;
  }
  if (survivors.length === 0) parts[0] += "\n- none";
  return { markdown: `${parts[0]}\n`, parts: parts.map((part) => `${part}\n`), ok: errors.length === 0, tested };
}

/** What `file` reads in this checkout. */
const sourceOf = (file) => (existsSync(path.join(repoRoot, file)) ? readFileSync(path.join(repoRoot, file), "utf8") : undefined);

const readJson = (file) => JSON.parse(readFileSync(file, "utf8"));

function writeJson(file, value) {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify(value));
}

/** A variable the workflow sets; without it a command would inspect nothing and pass. */
function required(name) {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not set`);
  return value;
}

/** Every shard the run started. */
function startedShards() {
  const expected = JSON.parse(required("MUTATION_SHARDS"));
  if (expected.length === 0) throw new Error("MUTATION_SHARDS names no shard: the run's shard list is lost");
  return expected;
}

/** `file` out of each shard's artifact under `dir`, where each is downloaded into its own directory. */
function fromShards(dir, file) {
  return (existsSync(dir) ? readdirSync(dir) : [])
    .map((name) => ({ slug: name.replace(/^mutation-shard-/, ""), file: path.join(dir, name, file) }))
    .filter((shard) => existsSync(shard.file))
    .map((shard) => ({ slug: shard.slug, json: readJson(shard.file) }));
}

if (isInvokedDirectly(process.argv[1], import.meta.url)) {
  const [command, input, out, extra] = process.argv.slice(2);
  if (command === "shards") {
    const all = await ranges();
    if (all.length === 0) throw new Error(`no mutant in ${MUTATE.join(", ")}`);
    process.stdout.write(JSON.stringify(pack(all)));
  } else if (command === "baseline" && input && out && extra) {
    const week = Math.floor(Date.now() / (7 * 24 * 60 * 60 * 1000));
    const results = readJson(input);
    writeJson(out, baselineFor(results, required("MUTATE"), week));
    writeJson(extra, hintsFor(results, required("MUTATE"), week, sourceOf));
  } else if (command === "measured" && input) {
    const nothing = unmeasured(readJson(input), required("MUTATE"));
    if (nothing.length > 0) {
      console.error(`${nothing.join("\n")}\nNo test file in config/stryker.config.mjs runs these lines, or Stryker found nothing to mutate.`);
      process.exitCode = 1;
    }
  } else if (command === "merge" && input && out) {
    const results = fromShards(input, "stryker-incremental.json").map(({ slug, json }) => ({ slug, results: json }));
    const merged = merge(results, startedShards(), sourceOf);
    if (merged) writeJson(out, merged);
    else console.log("::warning::No shard kept a result, so the next run starts from an older run's.");
  } else if (command === "report" && input && out) {
    const reports = fromShards(input, path.join("mutation", "mutation.json")).map(({ slug, json }) => ({ slug, report: json }));
    const { parts, ok, tested } = summarize(reports, startedShards(), extra);
    writeFileSync(out, parts[0]);
    parts.slice(1).forEach((part, i) => writeFileSync(continuationOf(out, i + 2), part));
    process.exitCode = ok ? 0 : tested > 0 ? 3 : 1;
  } else {
    throw new Error("usage: mutation.mjs shards | baseline <results.json> <out.json> <hints.json> | measured <mutation.json> | merge <dir> <out.json> | report <dir> <out.md> [run url]");
  }
}
