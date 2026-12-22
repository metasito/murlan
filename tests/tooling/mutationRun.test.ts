import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { globSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { pathToFileURL } from "node:url";
import path from "node:path";
import { Instrumenter } from "@stryker-mutator/instrumenter";
import { loadWorkflow, stepIn } from "../helpers/workflow.ts";
import { DATABASE_BACKED_DIR, SHARD_MUTANTS, SLOW_SHARD_MUTANTS, budgetOf, continuationOf, shards, summarize } from "../../tools/ci/mutation.mjs";
import { MUTATE, nodeArgs } from "../../stryker.config.mjs";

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

const all = await shards();

test("each file's shards cover its every line once, in order", () => {
  const files = [...new Set(all.map((s) => s.file))];
  assert.ok(files.length >= 20, `only ${files.length} files sharded`);
  assert.ok(files.includes(movesFile));
  assert.ok(files.some((f) => f.startsWith("server/game/")), "no server/game shard");
  for (const file of files) {
    const ranges = all.filter((s) => s.file === file);
    const lines = readFileSync(path.join(repoRoot, file), "utf8").split("\n").length;
    assert.equal(ranges[0].start, 1, file);
    for (const [i, r] of ranges.entries()) {
      assert.ok(r.start <= r.end, `${r.mutate} is empty`);
      assert.equal(r.mutate, `${file}:${r.start}-${r.end}`);
      if (i > 0) assert.equal(r.start, ranges[i - 1].end + 1, `a gap or an overlap before ${r.mutate}`);
    }
    assert.equal(ranges.at(-1)?.end, lines, `${file}'s last lines are in no shard`);
  }
  assert.equal(new Set(all.map((s) => s.slug)).size, all.length, "two shards share a slug, so a cache or an artifact");
  assert.ok(all.every((s) => /^[\w.-]+$/.test(s.slug)), "a slug is not a valid artifact or cache name");
});

test("every file the database-backed tests reach is cut into smaller shards than the rest", () => {
  assert.ok(SLOW_SHARD_MUTANTS < SHARD_MUTANTS);
  assert.equal(budgetOf(movesFile), SHARD_MUTANTS);
  const slow = [...new Set(all.map((s) => s.file))].filter((file) => file.startsWith(DATABASE_BACKED_DIR));
  assert.ok(slow.includes("server/game/gameTurn.ts"), `${DATABASE_BACKED_DIR} holds none of the files it was made for`);
  for (const file of slow) assert.equal(budgetOf(file), SLOW_SHARD_MUTANTS, `${file} is cut to the unit-tested budget`);
  const turn = all.filter((s) => s.file === "server/game/gameTurn.ts");
  assert.ok(turn.length >= 2, "gameTurn.ts is one shard: the database-backed budget is not applied");
});

test("every mutant Stryker places lands in exactly one shard, and a shard outgrows the budget only where no cut can split it", async () => {
  const files = MUTATE.flatMap((pattern) => globSync(pattern, { cwd: repoRoot }))
    .map((file) => file.split(path.sep).join("/"))
    .sort();
  let total = 0;
  for (const file of files) {
    const mutants = await placed(file);
    const whole = mutants.length;
    total += whole;
    const ranges = all.filter((s) => s.file === file);
    if (whole === 0) {
      assert.deepEqual(ranges, [], `${file} has no mutant, so a shard of it would report nothing every week`);
      continue;
    }
    let inRanges = 0;
    for (const r of ranges) {
      const n = (await placed(file, r)).length;
      assert.equal(n, r.mutants, `${r.mutate} holds ${n} mutants, not the ${r.mutants} it was sized by`);
      assert.equal(within(mutants, r.start, r.end), n, `${r.mutate}: the line arithmetic below disagrees with Stryker's own range`);
      assert.ok(n > 0, `${r.mutate} holds no mutant`);
      if (n > budgetOf(file)) {
        for (let cut = r.start; cut < r.end; cut++) {
          const [head, tail] = [within(mutants, r.start, cut), within(mutants, cut + 1, r.end)];
          assert.ok(head === 0 || tail === 0 || head + tail < n,`${r.mutate} holds ${n} mutants, over the ${budgetOf(file)} a cold shard can test in its hour, yet cuts after line ${cut}`);
        }
      }
      inRanges += n;
    }
    assert.equal(inRanges, whole, `${file}: ${whole - inRanges} mutants straddle a cut and are in no shard`);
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
        mkdirSync(path.join(dir, `mutation-s${i}`), { recursive: true });
        writeFileSync(path.join(dir, `mutation-s${i}`, "mutation.json"), JSON.stringify(reportOf(`s${i}`, movesFile, [mutant(status, 4)]).report));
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
    const measured = (...statuses: string[]) => {
      writeFileSync(file, JSON.stringify(reportOf("a", movesFile, statuses.map((status) => mutant(status, 4))).report));
      return spawnSync(process.execPath, [path.join(repoRoot, "tools", "ci", "mutation.mjs"), "measured", file], { encoding: "utf8" });
    };
    assert.equal(measured("NoCoverage", "Survived").status, 0);
    assert.equal(measured("NoCoverage", "Killed").status, 0);
    const empty = measured("NoCoverage", "NoCoverage", "RuntimeError");
    assert.equal(empty.status, 1);
    assert.match(empty.stderr, /3 mutants, none tested/);
    assert.equal(measured().status, 1);
    writeFileSync(file, JSON.stringify({ files: {} }));
    assert.equal(spawnSync(process.execPath, [path.join(repoRoot, "tools", "ci", "mutation.mjs"), "measured", file]).status, 1);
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

test("a shard that runs out of time still keeps and uploads what it has", () => {
  const steps = loadWorkflow("mutation.yml").jobs.mutate.steps ?? [];
  assert.match(steps.find((s) => s.name === "Mutate")?.run ?? "", /npx stryker run --mutate "\$MUTATE" --incremental/);
  const save = steps.find((s) => s.uses?.startsWith("actions/cache/save@"));
  const upload = steps.find((s) => s.uses?.startsWith("actions/upload-artifact@"));
  assert.equal(save?.if, "always()");
  assert.equal(upload?.if, "always()");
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
  assert.equal(job.steps?.at(-1), step);
  assert.equal(Object.keys(workflow.jobs).at(-1), id);
});
