// Goes with tools/ci/mutationSeed.mjs, which says when.
import { test } from "node:test";
import assert from "node:assert/strict";
import { join } from "../../tools/ci/mutationSeed.mjs";
import { loadWorkflow } from "../helpers/workflow.ts";

const FILE = "lib/game/moves.ts";
const mutantAt = (line: number, killedBy: string) => ({ id: "0", mutatorName: "M", replacement: "x", status: "Killed", killedBy: [killedBy], coveredBy: ["0", "1"], location: { start: { line, column: 1 }, end: { line, column: 9 } } });
const report = (slug: string, tests: string[], ...mutants: ReturnType<typeof mutantAt>[]) => ({
  slug,
  results: { files: { [FILE]: { source: "code", mutants } }, testFiles: Object.fromEntries(tests.map((name, id) => [name, { source: name, tests: [{ id: String(id), name }] }])) },
});

test("the old run's reports join as one, each mutant once and with its own killer", () => {
  const joined = join([report("mutation-moves-1", ["a", "b"], mutantAt(3, "0"), mutantAt(7, "1")), report("mutation-moves-2", ["b", "a"], mutantAt(7, "0"), mutantAt(9, "1"))]);
  const held = joined.files[FILE].mutants.map((m: { location: { start: { line: number } }; killedBy: string[] }) => [m.location.start.line, m.killedBy[0].split(" > ")[0]]);
  assert.deepEqual(held, [[3, "a"], [7, "b"], [9, "a"]]);
  assert.throws(() => join([]), /no mutant/);
});

test("the workflow adopts them only when no run kept its own", () => {
  const steps = loadWorkflow("mutation.yml").jobs.shards.steps ?? [];
  const seed = steps.findIndex((s) => s.id === "seed");
  assert.equal(steps[seed]?.if, "steps.baseline.outputs.found != 'true'");
  assert.match(steps[seed].run ?? "", /gh run download 51108596194 [\s\S]*mutationSeed\.mjs "\$RUNNER_TEMP\/seed" "\$RUNNER_TEMP\/baseline\/stryker-incremental\.json"/);
  assert.equal(steps[seed + 1]?.if, "steps.baseline.outputs.found == 'true' || steps.seed.outputs.found == 'true'");
});
