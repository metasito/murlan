import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { globSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { pathToFileURL } from "node:url";
import path from "node:path";
import { Instrumenter } from "@stryker-mutator/instrumenter";
import { TapTestRunner } from "@stryker-mutator/tap-runner";
import { loadWorkflow, stepIn } from "../helpers/workflow.ts";
import { DATABASE_BACKED_DIR, RANGE_MUTANTS, REFRESH_WEEKS, SHARDS, SLOW_RANGE_MUTANTS, baselineFor, budgetOf, continuationOf, hintsFor, merge, mutantKey, pack, ranges, summarize } from "../../tools/ci/mutation.mjs";
import config, { MUTATE, nodeArgs } from "../../stryker.config.mjs";
import { ParallelTapRunner, orderFor } from "../../tools/ci/strykerTapRunner.mjs";

const repoRoot = path.resolve(import.meta.dirname, "..", "..");

type Mutant = { mutatorName: string; replacement: string; status: string; location: { start: { line: number } } };
const mutant = (status: string, line: number, replacement = "true", mutatorName = "ConditionalExpression"): Mutant => ({
  mutatorName,
  replacement,
  status,
  location: { start: { line } },
});
const movesFile = ["lib", "game", "moves.ts"].join("/");
const rulesFile = ["lib", "game", "rating.ts"].join("/");
const shard = (file: string, start: number, end: number, slug = `${file.replace(/\//g, "-")}-${start}`) => ({ file, start, end, mutate: `${file}:${start}-${end}`, slug });
const reportOf = (slug: string, file: string, mutants: Mutant[]) => ({ slug, report: { files: { [file]: { mutants } } } });

const silent = { debug() {}, info() {}, warn() {}, error() {}, trace() {}, fatal() {}, isDebugEnabled: () => false, isTraceEnabled: () => false };
const options = { plugins: null, excludedMutations: [], ignorers: [] };

type Placed = { location: { start: { line: number }; end: { line: number } } };

/** The mutants Stryker itself places in `file`, inside lines `start`–`end` when given, as `--mutate file:start-end` reads them. */
async function placed(file: string, range?: { start: number; end: number }): Promise<readonly Placed[]> {
  const mutate = range ? [{ start: { line: range.start - 1, column: 0 }, end: { line: range.end - 1, column: Number.MAX_SAFE_INTEGER } }] : true;
  const content = readFileSync(path.join(repoRoot, file), "utf8");
  const { mutants } = await new Instrumenter(silent as never).instrument([{ name: file, mutate, content }], options as never);
  return mutants;
}

/** What `--mutate file:start-end` keeps of a whole file's mutants: those that lie wholly inside the lines. */
const within = (mutants: readonly Placed[], start: number, end: number) =>
  mutants.filter((m) => m.location.start.line >= start - 1 && m.location.end.line <= end - 1).length;

const all = await ranges();

test("each file's ranges cover its every line once, in order", () => {
  const files = [...new Set(all.map((s) => s.file))];
  assert.ok(files.length >= 20, `only ${files.length} files sharded`);
  assert.ok(files.includes(movesFile));
  assert.ok(files.some((f) => f.startsWith("server/game/")), "no server/game shard");
  for (const file of files) {
    const own = all.filter((s) => s.file === file);
    const lines = readFileSync(path.join(repoRoot, file), "utf8").split("\n").length;
    assert.equal(own[0].start, 1, file);
    for (const [i, r] of own.entries()) {
      assert.ok(r.start <= r.end, `${r.mutate} is empty`);
      assert.equal(r.mutate, `${file}:${r.start}-${r.end}`);
      if (i > 0) assert.equal(r.start, own[i - 1].end + 1, `a gap or an overlap before ${r.mutate}`);
    }
    assert.equal(own.at(-1)?.end, lines, `${file}'s last lines are in no range`);
  }
});

test("the shards hold every range once, and none carries far more than its share", () => {
  const packed = pack(all);
  assert.equal(packed.length, SHARDS);
  assert.deepEqual(packed.flatMap((s) => s.mutate.split(",")).sort(), all.map((r) => r.mutate).sort());
  assert.equal(new Set(packed.map((s) => s.slug)).size, SHARDS, "two shards share a slug, so an artifact");
  const cost = new Map(all.map((r) => [r.mutate, r.mutants / budgetOf(r.file)]));
  const costs = packed.map((s) => s.mutate.split(",").reduce((sum, range) => sum + cost.get(range)!, 0));
  const mean = costs.reduce((a, b) => a + b) / SHARDS;
  assert.ok(Math.max(...costs) <= Math.max(1.5 * mean, ...cost.values()), `the heaviest shard holds ${Math.max(...costs)} against a mean of ${mean}`);
  assert.equal(pack(all.slice(0, 2)).length, 2, "a shard was started with nothing in it");
});

test("every file the database-backed tests reach is cut into smaller ranges than the rest", () => {
  assert.ok(SLOW_RANGE_MUTANTS < RANGE_MUTANTS);
  assert.equal(budgetOf(movesFile), RANGE_MUTANTS);
  const slow = [...new Set(all.map((s) => s.file))].filter((file) => file.startsWith(DATABASE_BACKED_DIR));
  assert.ok(slow.includes("server/game/gameTurn.ts"), `${DATABASE_BACKED_DIR} holds none of the files it was made for`);
  for (const file of slow) assert.equal(budgetOf(file), SLOW_RANGE_MUTANTS, `${file} is cut to the unit-tested budget`);
  const turn = all.filter((s) => s.file === "server/game/gameTurn.ts");
  assert.ok(turn.length >= 2, "gameTurn.ts is one range: the database-backed budget is not applied");
});

test("every mutant Stryker places lands in exactly one range, and a range outgrows the budget only where no cut can split it", async () => {
  const files = MUTATE.flatMap((pattern) => globSync(pattern, { cwd: repoRoot }))
    .map((file) => file.split(path.sep).join("/"))
    .sort();
  let total = 0;
  for (const file of files) {
    const mutants = await placed(file);
    const whole = mutants.length;
    total += whole;
    const own = all.filter((s) => s.file === file);
    if (whole === 0) {
      assert.deepEqual(own, [], `${file} has no mutant, so a range of it would report nothing every week`);
      continue;
    }
    let inRanges = 0;
    for (const r of own) {
      const n = (await placed(file, r)).length;
      assert.equal(n, r.mutants, `${r.mutate} holds ${n} mutants, not the ${r.mutants} it was sized by`);
      assert.equal(within(mutants, r.start, r.end), n, `${r.mutate}: the line arithmetic below disagrees with Stryker's own range`);
      assert.ok(n > 0, `${r.mutate} holds no mutant`);
      if (n > budgetOf(file)) {
        for (let cut = r.start; cut < r.end; cut++) {
          const [head, tail] = [within(mutants, r.start, cut), within(mutants, cut + 1, r.end)];
          assert.ok(head === 0 || tail === 0 || head + tail < n,`${r.mutate} holds ${n} mutants, over its budget of ${budgetOf(file)}, yet cuts after line ${cut}`);
        }
      }
      inRanges += n;
    }
    assert.equal(inRanges, whole, `${file}: ${whole - inRanges} mutants straddle a cut and are in no range`);
  }
  assert.ok(total >= 1000, `only ${total} mutants placed: the instrumenter no longer sees the code`);
});

test("every survivor is filed as file:line, mutator and replacement, with its file's score", () => {
  const { markdown, ok } = summarize(
    [reportOf("a", movesFile, [mutant("Killed", 4), mutant("Survived", 11), mutant("Timeout", 5), mutant("NoCoverage", 3, "+1", "UnaryOperator")])],
    [shard(movesFile, 1, 19, "a")],
  );
  assert.equal(ok, true);
  assert.match(markdown, /3 mutants tested, 2 undetected/);
  assert.match(markdown, new RegExp(`\\| \`${movesFile}\` \\| 50\\.0% \\| 1 \\| 1 \\| 1 \\| 1 \\|`));
  assert.match(markdown, new RegExp(`- \`${movesFile}:3\` UnaryOperator → \`\\+1\` \\(no test runs it\\)\\n- \`${movesFile}:11\` ConditionalExpression → \`true\`\\n`));
});

test("two shards of one file are scored as one file", () => {
  const { markdown, ok } = summarize(
    [reportOf("a", movesFile, [mutant("Killed", 4), mutant("Survived", 5)]), reportOf("b", movesFile, [mutant("Killed", 14), mutant("Survived", 15)])],
    [shard(movesFile, 1, 10, "a"), shard(movesFile, 11, 19, "b")],
  );
  assert.equal(ok, true);
  assert.match(markdown, new RegExp(`\\| \`${movesFile}\` \\| 50\\.0% \\| 2 \\| 0 \\| 2 \\| 0 \\|`));
  assert.match(markdown, new RegExp(`${movesFile}:5\`[^\\n]*\\n- \`${movesFile}:15\``));
});

test("a run that tested no mutant is an error, not a perfect score", () => {
  const { markdown, ok } = summarize([reportOf("a", movesFile, [mutant("NoCoverage", 3)])], [shard(movesFile, 1, 19, "a")]);
  assert.equal(ok, false);
  assert.match(markdown, /No mutant was tested/);
});

test("a range that tested none of its mutants is an error, though its own shard's other range tested some", () => {
  const { markdown, ok } = summarize(
    [{ slug: "a", report: { files: { [movesFile]: { mutants: [mutant("Killed", 4), mutant("NoCoverage", 14)] } } } }],
    [{ slug: "a", mutate: `${movesFile}:1-10,${movesFile}:11-19` }],
  );
  assert.equal(ok, false);
  assert.match(markdown, new RegExp(`\`${movesFile}:11-19\`: 1 mutants, none tested`));
  assert.doesNotMatch(markdown, new RegExp(`\`${movesFile}:1-10\`: `));
});

test("a mutant a shard only carried over from the baseline is its own shard's to count", () => {
  const { markdown } = summarize(
    [reportOf("a", movesFile, [mutant("Killed", 4), mutant("Survived", 14)]), reportOf("b", movesFile, [mutant("Killed", 4), mutant("Killed", 14)])],
    [shard(movesFile, 1, 10, "a"), shard(movesFile, 11, 19, "b")],
  );
  assert.match(markdown, /2 mutants tested, 0 undetected/);
});

test("a shard that holds mutants but tested none is an error, though the rest of the run tested some", () => {
  const { markdown, ok } = summarize(
    [reportOf("a", movesFile, [mutant("Killed", 4)]), reportOf("b", rulesFile, [mutant("NoCoverage", 3), mutant("Pending", 9)])],
    [shard(movesFile, 1, 19, "a"), shard(rulesFile, 1, 40, "b")],
  );
  assert.equal(ok, false);
  assert.match(markdown, new RegExp(`\`${rulesFile}:1-40\`: 2 mutants, none tested`));
  assert.doesNotMatch(markdown, new RegExp(`\`${movesFile}:1-19\`: `));
});

test("a shard whose report holds no mutant is an error: no shard is started empty", () => {
  for (const files of [{}, { [rulesFile]: { mutants: [] } }]) {
    const { markdown, ok } = summarize(
      [reportOf("a", movesFile, [mutant("Killed", 4)]), { slug: "b", report: { files } }],
      [shard(movesFile, 1, 19, "a"), shard(rulesFile, 1, 40, "b")],
    );
    assert.equal(ok, false);
    assert.match(markdown, new RegExp(`\`${rulesFile}:1-40\`: 0 mutants, none tested`));
  }
});

test("a shard with no report fails the run and is named", () => {
  const { markdown, ok } = summarize([reportOf("a", movesFile, [mutant("Killed", 4)])], [shard(movesFile, 1, 10, "a"), shard(movesFile, 11, 19, "b")]);
  assert.equal(ok, false);
  assert.match(markdown, new RegExp(`\`${movesFile}:11-19\`: no report`));
});

test("a replacement holding backticks and newlines stays one code span", () => {
  const { markdown } = summarize([reportOf("a", movesFile, [mutant("Killed", 1), mutant("Survived", 2, "`a`\n  + b", "StringLiteral")])], [shard(movesFile, 1, 19, "a")]);
  assert.match(markdown, /StringLiteral → `` `a` \+ b ``$/m);
});

test("an oversize survivor list is split into comments, and no survivor is dropped", () => {
  const survivors = Array.from({ length: 2500 }, (_, i) => mutant("Survived", i + 1, `value${i + 1} ${"x".repeat(60)}`));
  const { parts, markdown, ok } = summarize([reportOf("a", movesFile, [mutant("Killed", 9999), ...survivors])], [shard(movesFile, 1, 9999, "a")]);
  assert.equal(ok, true);
  assert.ok(parts.length > 1, "the planted list must overflow one comment");
  assert.equal(markdown, parts[0]);
  for (const part of parts) assert.ok(part.length <= 60000, `a comment of ${part.length} characters`);
  const text = parts.join("\n");
  assert.doesNotMatch(text, /…and \d+ more/);
  for (let line = 1; line <= 2500; line++) assert.ok(text.includes(`\`${movesFile}:${line}\` `), `survivor at line ${line} was dropped`);
  assert.equal(text.match(/^- `lib\/game\/moves\.ts:/gm)?.length, 2500);
});

test("a report that fits is one comment, and continuation files are named in order", () => {
  const { parts } = summarize([reportOf("a", movesFile, [mutant("Killed", 4), mutant("Survived", 5)])], [shard(movesFile, 1, 19, "a")]);
  assert.equal(parts.length, 1);
  assert.equal(continuationOf("mutation-report.md", 2), "mutation-report.part-0002.md");
  assert.ok(continuationOf("r.md", 2) < continuationOf("r.md", 10));
});

test("a red test file reads as red to the tap runner, and one holding a handle open still ends", { timeout: 60_000 }, async () => {
  const runner = path.dirname(createRequire(path.join(repoRoot, "package.json")).resolve("@stryker-mutator/tap-runner/package.json"));
  const load = (file: string) => import(pathToFileURL(path.join(runner, "dist", "src", file)).href);
  const { buildArguments, captureTapResult } = await load("tap-helper.js");
  const dir = mkdtempSync(path.join(tmpdir(), "mutation-tap-"));
  try {
    const read = async (body: string) => {
      const file = path.join(dir, "case.test.mjs");
      writeFileSync(file, `import { test } from "node:test";\nimport assert from "node:assert/strict";\nsetInterval(() => {}, 1000);\n${body}\n`);
      const { NODE_TEST_CONTEXT: _, ...env } = process.env;
      const { result, failedTests } = await captureTapResult(spawn(process.execPath, buildArguments(nodeArgs, path.join(runner, "dist", "src", "setup", "hook.cjs"), file), { cwd: dir, env }), false);
      return { ok: result.ok, count: result.count, failed: failedTests.map((t: { name: string }) => t.name) };
    };
    assert.deepEqual(await read('test("holds", () => {});\ntest("breaks", () => assert.equal(1, 2));'), { ok: false, count: 2, failed: ["breaks"] });
    assert.deepEqual(await read('test("holds", () => {});'), { ok: true, count: 1, failed: [] });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("the report's exit tells a lost shard from a run that measured nothing", () => {
  const out = mkdtempSync(path.join(tmpdir(), "mutation-report-"));
  const dir = path.join(out, "shards");
  try {
    const report = (statuses: string[]) => {
      for (const [i, status] of statuses.entries()) {
        mkdirSync(path.join(dir, `mutation-shard-s${i}`, "mutation"), { recursive: true });
        writeFileSync(path.join(dir, `mutation-shard-s${i}`, "mutation", "mutation.json"), JSON.stringify(reportOf(`s${i}`, movesFile, [mutant(status, i + 1)]).report));
      }
      const env = { ...process.env, MUTATION_SHARDS: JSON.stringify(statuses.map((_, i) => shard(movesFile, i + 1, i + 1, `s${i}`))) };
      return spawnSync(process.execPath, [path.join(repoRoot, "tools", "ci", "mutation.mjs"), "report", dir, path.join(out, "out.md")], { env, encoding: "utf8" }).status;
    };
    assert.equal(report(["Killed", "Killed"]), 0);
    assert.equal(report(["Killed", "RuntimeError"]), 3);
    assert.equal(report(["RuntimeError", "RuntimeError"]), 1);
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
});

test("a shard that tested none of its mutants fails its own job, and one that tested any does not", () => {
  const out = mkdtempSync(path.join(tmpdir(), "mutation-measured-"));
  try {
    const file = path.join(out, "mutation.json");
    const env = { ...process.env, MUTATE: `${movesFile}:1-19` };
    const measured = (...statuses: string[]) => {
      writeFileSync(file, JSON.stringify(reportOf("a", movesFile, statuses.map((status) => mutant(status, 4))).report));
      return spawnSync(process.execPath, [path.join(repoRoot, "tools", "ci", "mutation.mjs"), "measured", file], { env, encoding: "utf8" });
    };
    assert.equal(measured("NoCoverage", "Survived").status, 0);
    assert.equal(measured("NoCoverage", "Killed").status, 0);
    const empty = measured("NoCoverage", "NoCoverage", "RuntimeError");
    assert.equal(empty.status, 1);
    assert.match(empty.stderr, /3 mutants, none tested/);
    assert.equal(measured().status, 1);
    writeFileSync(file, JSON.stringify({ files: {} }));
    assert.equal(spawnSync(process.execPath, [path.join(repoRoot, "tools", "ci", "mutation.mjs"), "measured", file], { env }).status, 1);
    writeFileSync(file, JSON.stringify(reportOf("a", movesFile, [mutant("Killed", 4)]).report));
    assert.equal(spawnSync(process.execPath, [path.join(repoRoot, "tools", "ci", "mutation.mjs"), "measured", file], { env: { ...env, MUTATE: "" } }).status, 1, "told no range, it passed without looking");
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
  const steps = loadWorkflow("mutation.yml").jobs.mutate.steps ?? [];
  const mutate = steps.findIndex((s) => s.name === "Mutate");
  assert.equal(steps[mutate + 1]?.run, "node tools/ci/mutation.mjs measured reports/mutation/mutation.json");
  assert.equal(steps[mutate + 1]?.if, undefined);
});

test("mutation.yml runs weekly or on demand, never on a push or a pull request", () => {
  const on = loadWorkflow("mutation.yml").on as Record<string, unknown>;
  assert.deepEqual(Object.keys(on).sort(), ["schedule", "workflow_dispatch"]);
  const [cron] = (on.schedule as { cron: string }[]).map((c) => c.cron.split(" "));
  assert.notEqual(cron[0], "0", "on the hour, where GitHub's scheduler queues hardest");
  assert.match(cron[4], /^[0-6]$/, "not weekly");
});

type Placement = { start: { line: number; column: number }; end: { line: number; column: number } };
const at = (line: number): Placement => ({ start: { line, column: 1 }, end: { line, column: 9 } });
/** A Stryker report of `file`, whose text is `source`, tested by the one file `a.test.ts`. */
const resultsOf = (file: string, source: string, mutants: { line: number; status: string }[], testId = "0", testSource = "t1") => ({
  files: { [file]: { language: "typescript", source, mutants: mutants.map(({ line, status }) => ({ id: String(line), mutatorName: "M", replacement: "x", status, killedBy: [testId], coveredBy: [testId], location: at(line) })) } },
  testFiles: { "a.test.ts": { source: testSource, tests: [{ id: testId, name: "a" }] } },
});
const lines = Array.from({ length: 400 }, (_, i) => `line ${i + 1}`);

test("a mutant's result is reused for three weeks and measured afresh in the fourth, wherever it has moved", () => {
  const results = resultsOf(movesFile, lines.join("\n"), lines.map((_, i) => ({ line: i + 1, status: "Killed" })));
  const mutate = `${movesFile}:1-400`;
  const kept = (week: number, from = results) => new Set(baselineFor(from, mutate, week).files[movesFile].mutants.map((m: { id: string }) => m.id));
  const weeks = Array.from({ length: REFRESH_WEEKS }, (_, w) => kept(w));
  for (let line = 1; line <= lines.length; line++) assert.equal(weeks.filter((w) => !w.has(String(line))).length, 1, `line ${line} is not measured afresh once in ${REFRESH_WEEKS} weeks`);
  for (const w of weeks) assert.ok(w.size > 0.6 * lines.length && w.size < 0.9 * lines.length, `${lines.length - w.size} of ${lines.length} fall due in one week`);
  assert.deepEqual(kept(REFRESH_WEEKS), weeks[0]);

  const moved = resultsOf(movesFile, ["new", ...lines].join("\n"), lines.map((_, i) => ({ line: i + 2, status: "Killed" })));
  assert.deepEqual([...kept(1, moved)].map((id) => String(Number(id) - 1)), [...weeks[1]]);
});

test("a shard starts from its own files' results only", () => {
  const results = { ...resultsOf(movesFile, "a", []), files: { ...resultsOf(movesFile, "a", []).files, ...resultsOf(rulesFile, "b", []).files } };
  assert.deepEqual(Object.keys(baselineFor(results, `${rulesFile}:1-4`, 0).files), [rulesFile]);
});

test("the next run starts from each range's own shard, with its tests told apart by name", () => {
  const sources: Record<string, string> = { [movesFile]: "code", "a.test.ts": "t1", "b.test.ts": "t2" };
  const expected = [shard(movesFile, 1, 10, "a"), shard(movesFile, 11, 19, "b")];
  const a = resultsOf(movesFile, "code", [{ line: 4, status: "Killed" }, { line: 14, status: "Survived" }], "0");
  const b = { ...resultsOf(movesFile, "code", [{ line: 4, status: "Survived" }, { line: 14, status: "Killed" }], "0"), testFiles: { "b.test.ts": { source: "t2", tests: [{ id: "0", name: "b" }] } } };
  const merged = merge([{ slug: "a", results: a }, { slug: "b", results: b }], expected, (f) => sources[f]);
  const held = merged.files[movesFile].mutants.map((m: { status: string; location: Placement; killedBy: string[] }) => [m.location.start.line, m.status, m.killedBy]);
  assert.deepEqual(held, [[4, "Killed", ["a.test.ts > a"]], [14, "Killed", ["b.test.ts > b"]]]);
  assert.deepEqual(Object.values(merged.testFiles).flatMap((f: any) => f.tests.map((t: { id: string }) => t.id)), ["a.test.ts > a", "b.test.ts > b"]);
});

test("a dead shard's untouched baseline is not passed on as this week's results", () => {
  const expected = [shard(movesFile, 1, 19, "a")];
  const sources: Record<string, string> = { [movesFile]: "code", "a.test.ts": "changed since" };
  const stale = resultsOf(movesFile, "code", [{ line: 4, status: "Survived" }]);
  assert.equal(merge([{ slug: "a", results: stale }], expected, (f) => sources[f]), null);
  const fresh = resultsOf(movesFile, "code", [{ line: 4, status: "Survived" }], "0", "changed since");
  assert.equal(merge([{ slug: "a", results: fresh }], expected, (f) => sources[f])?.files[movesFile].mutants.length, 1);
});

/** Last week's results of 400 mutants, both tests covering each: b killed those on odd lines, the rest survived. */
function lastWeek() {
  const source = lines.join("\n");
  const placed = lines.map((_, i) => ({ line: i + 1, status: i % 2 ? "Survived" : "Killed" }));
  const results = { ...resultsOf(movesFile, source, placed), testFiles: { "a.test.ts": { source: "a1", tests: [{ id: "0", name: "a" }] }, "b.test.ts": { source: "b1", tests: [{ id: "1", name: "b" }] } } };
  for (const m of results.files[movesFile].mutants) Object.assign(m, { coveredBy: ["0", "1"], killedBy: m.status === "Killed" ? ["1"] : [] });
  return results;
}
const keyAt = (line: number) => mutantKey(movesFile, { mutatorName: "M", replacement: "x", location: at(line) });
const readsAs = (sources: Record<string, string>) => (file: string) => sources[file];

test("a rerun is told each mutant's killer, and a survivor's tests that read the same, save when it is due afresh", () => {
  const results = lastWeek();
  const hints = hintsFor(results, `${movesFile}:1-400`, 0, readsAs({ [movesFile]: lines.join("\n"), "a.test.ts": "a1", "b.test.ts": "changed" }));
  const kept = new Set(baselineFor(results, `${movesFile}:1-400`, 0).files[movesFile].mutants.map((m: { id: string }) => Number(m.id)));
  assert.ok(kept.size > 0 && kept.size < lines.length);
  for (let line = 1; line <= lines.length; line++) {
    const survivor = line % 2 === 0;
    assert.deepEqual(hints[keyAt(line)], !survivor ? { killer: "b.test.ts" } : kept.has(line) ? { passed: ["a.test.ts"] } : undefined, `line ${line}`);
  }
});

test("a hint follows its own mutant to where it moved, and is dropped where another could pass for it", () => {
  const moved = ["new", ...lines.slice(0, 200), "new", ...lines.slice(200)];
  const hintsIn = (now: string[]) => hintsFor(lastWeek(), `${movesFile}:1-400`, 0, readsAs({ [movesFile]: now.join("\n"), "a.test.ts": "a1", "b.test.ts": "b1" }));
  const hints = hintsIn(moved);
  assert.deepEqual(hints[keyAt(100)], { killer: "b.test.ts" }, "line 99 is now line 100");
  assert.deepEqual(hints[keyAt(303)], { killer: "b.test.ts" }, "line 301 is now line 303");
  assert.equal(hints[keyAt(203)], undefined, "a new line beside it");
  const copied = hintsIn([...lines, ...lines.slice(90, 110)]);
  assert.equal(copied[keyAt(99)], undefined, "the same lines stand twice");
  assert.deepEqual(copied[keyAt(301)], { killer: "b.test.ts" });
});

test("a mutant runs its killer first and every test it is not known to have passed", () => {
  const files = ["a", "b", "c"];
  assert.deepEqual(orderFor(files, undefined), files);
  assert.deepEqual(orderFor(files, { killer: "c" }), ["c", "a", "b"]);
  assert.deepEqual(orderFor(files, { killer: "gone" }), files);
  assert.deepEqual(orderFor(files, { passed: ["a", "c"] }), ["b"]);
  assert.deepEqual(orderFor(files, { passed: files }), files, "no test left would pass for a survivor");
});

test("the runner asks for a mutant's hint by the place Stryker reports it at", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "mutation-hints-"));
  const held = process.env.MUTATION_HINTS;
  const run = TapTestRunner.prototype.mutantRun;
  try {
    process.env.MUTATION_HINTS = path.join(dir, "hints.json");
    writeFileSync(process.env.MUTATION_HINTS, JSON.stringify({ [keyAt(5)]: { killer: "b" } }));
    const runner = new ParallelTapRunner({} as never, {} as never, "__stryker__");
    TapTestRunner.prototype.mutantRun = async ({ testFilter }: any) => testFilter;
    const ordered = (line: number) => runner.mutantRun({ testFilter: ["a", "b"], activeMutant: { id: "7", fileName: path.join(repoRoot, movesFile), mutatorName: "M", replacement: "x", location: { start: { line, column: 0 }, end: { line, column: 8 } } } } as never);
    assert.deepEqual(await ordered(4), ["b", "a"]);
    assert.deepEqual(await ordered(5), ["a", "b"], "the next line's mutant took the hint");
    process.env.MUTATION_HINTS = path.join(dir, "missing.json");
    assert.throws(() => new ParallelTapRunner({} as never, {} as never, "__stryker__"), /ENOENT/);
  } finally {
    TapTestRunner.prototype.mutantRun = run;
    if (held === undefined) delete process.env.MUTATION_HINTS;
    else process.env.MUTATION_HINTS = held;
    rmSync(dir, { recursive: true, force: true });
  }
});

test("the initial run takes several files at a time, and loses no result, coverage or failure", { timeout: 60_000 }, async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "mutation-dry-"));
  try {
    const write = (name: string, body: string) => {
      const file = path.join(dir, `${name}.test.mjs`);
      writeFileSync(file, `import { test } from "node:test";\nimport { existsSync, writeFileSync } from "node:fs";\n(globalThis.__stryker__ ??= {}).mutantCoverage = { static: { ${JSON.stringify(name)}: 1 }, perTest: {} };\n${body}\n`);
      return file;
    };
    // Each waits for the other to start, so one at a time neither ends.
    const meets = (own: string, other: string) => write(own, `test("meets", async () => {
      writeFileSync(${JSON.stringify(path.join(dir, own))}, "");
      const until = Date.now() + 15_000;
      while (!existsSync(${JSON.stringify(path.join(dir, other))})) {
        if (Date.now() > until) throw new Error("ran alone");
        await new Promise((r) => setTimeout(r, 20));
      }
    });`);
    const files = [write("slow", `test("waits", () => new Promise((r) => setTimeout(r, 1500)));`), meets("a", "b"), meets("b", "a"), write("c", 'test("holds", () => {});')];
    const silentLog = { isDebugEnabled: () => false } as never;
    const runner = new ParallelTapRunner({ concurrency: 2, tap: { testFiles: files, nodeArgs, forceBail: false } } as never, silentLog, "__stryker__");
    const dryRun = async (testFiles: string[], disableBail = false) => {
      const { NODE_TEST_CONTEXT: held } = process.env;
      delete process.env.NODE_TEST_CONTEXT;
      try {
        return (await runner.dryRun({ disableBail, testFiles } as never)) as any;
      } finally {
        if (held !== undefined) process.env.NODE_TEST_CONTEXT = held;
      }
    };
    const green = await dryRun(files);
    assert.equal(green.status, "complete");
    assert.deepEqual(green.tests.map((t: { id: string; status: number }) => [path.basename(t.id), t.status]).sort(), [["a.test.mjs", 0], ["b.test.mjs", 0], ["c.test.mjs", 0], ["slow.test.mjs", 0]]);
    for (const { id } of green.tests) assert.deepEqual(green.mutantCoverage.perTest[id], { [path.basename(id, ".test.mjs")]: 1 });
    const spent = green.tests.map((t: { timeSpentMs: number }) => t.timeSpentMs);
    assert.deepEqual(spent, [...spent].sort((x, y) => x - y));
    assert.deepEqual(Object.keys(green.mutantCoverage.perTest), green.tests.map((t: { id: string }) => t.id), "Stryker gives a mutant its files in the coverage's order");
    const red = await dryRun([files[3], write("d", 'test("breaks", () => { throw new Error("planted"); });')], true);
    assert.deepEqual(red.tests.map((t: { status: number }) => t.status).sort(), [0, 1]);
    assert.match(red.tests.find((t: { status: number }) => t.status === 1).failureMessage, /breaks/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a report cut short is named as one: it fails the initial run with no failed test to name", () => {
  const runner = new ParallelTapRunner({ concurrency: 1, tap: {} } as never, {} as never, "__stryker__") as any;
  const cut = { result: { ok: false, count: 7, failures: [{ tapError: "no plan" }] }, failedTests: [] };
  assert.match(runner.tapResultToTestResult("a.test.ts", cut, 1).failureMessage, /no test failed.*no plan.*after 7 tests/);
});

test("Stryker runs that runner, and gives a mutant no less time than the overhead it no longer reports", () => {
  assert.equal(config.testRunner, "murlan-tap");
  assert.ok(config.plugins.includes(path.join(repoRoot, "tools", "ci", "strykerTapRunner.mjs")));
  assert.ok(config.timeoutMS >= 117_000, "112 s of overhead and Stryker's own 5 s");
});

test("mutation.yml hands each run's results to the next, past the week between them", () => {
  const { jobs } = loadWorkflow("mutation.yml");
  const uploads = Object.values(jobs).flatMap((job) => job.steps ?? []).filter((s) => s.uses?.startsWith("actions/upload-artifact@"));
  const kept = uploads.find((s) => s.with?.name === "mutation-results");
  assert.ok(Number(kept?.with?.["retention-days"]) >= 28, "the results are gone before the next runs");
  assert.match(jobs.shards.steps?.find((s) => s.id === "baseline")?.run ?? "", /gh run download "\$run" --name mutation-results /);
  assert.equal(jobs.shards.permissions?.actions, "read", "the download is refused, and every run starts with nothing");
  const steps = jobs.mutate.steps ?? [];
  const start = steps.findIndex((s) => s.run?.includes("mutation.mjs baseline"));
  assert.ok(start >= 0 && start < steps.findIndex((s) => s.name === "Mutate"));
  assert.match(steps[start].run ?? "", / reports\/stryker-incremental\.json "\$RUNNER_TEMP\/hints\.json"\necho "MUTATION_HINTS=\$RUNNER_TEMP\/hints\.json" >> "\$GITHUB_ENV"/);
  assert.equal(config.incrementalFile, "reports/stryker-incremental.json");
  const handed = steps.find((s) => s.with?.name === "mutation-shard-${{ matrix.slug }}");
  assert.equal(handed?.if, "always()", "a shard that runs out of time loses what it tested");
  assert.match(String(handed?.with?.path), /reports\/mutation\/mutation\.json\s+reports\/stryker-incremental\.json/);
  assert.match(steps.find((s) => s.name === "Mutate")?.run ?? "", /npx stryker run --mutate "\$MUTATE" --incremental/);
});

test("mutation.yml files every run on the one issue, after every shard", () => {
  const workflow = loadWorkflow("mutation.yml");
  const { id, job, step } = stepIn(workflow, "Report the survivors to the tracker");
  assert.equal(job.if, "${{ !cancelled() }}", "a run with a red shard must still report");
  assert.deepEqual(job.needs, ["shards", "mutate"]);
  assert.equal(job.permissions?.issues, "write");
  assert.match(step.run ?? "", /bash tools\/ci\/report-to-tracker\.sh "Mutation testing: surviving mutants" mutation-report\.md mutation\n/);
  assert.match(step.run ?? "", /0\|3\) ;;\s+\*\) bash tools\/ci\/report-to-tracker\.sh "Mutation testing: the run measured nothing" mutation-report\.md mutation[^\n]*\n\s+exit "\$status"/, "a run that measured nothing must not be filed as a list of survivors");
  assert.match(step.run ?? "", /report-to-tracker\.sh --close "Mutation testing: the run measured nothing"/);
  assert.match(step.run ?? "", /for part in mutation-report\.part-\*\.md; do[\s\S]*report-to-tracker\.sh "Mutation testing: surviving mutants" "\$part" mutation[\s\S]*done\n/, "the continuation comments must be filed too");
  assert.match(step.run ?? "", /exit "\$status"\s*$/, "a failed report must fail the run");
  assert.equal(step.if, "${{ !cancelled() }}", "results that cannot be joined must not silence the report");
  assert.equal(job.steps?.at(-1), step);
  assert.equal(Object.keys(workflow.jobs).at(-1), id);
});
