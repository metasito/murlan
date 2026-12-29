// When soak.yml plays, and what: seeds of that night's own.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { loadWorkflow, stepIn } from "../helpers/workflow.ts";

test("both soaks play every week, whatever the last run found", () => {
  const { on, jobs } = loadWorkflow("soak.yml") as { on: { schedule: { cron: string }[] }; jobs: ReturnType<typeof loadWorkflow>["jobs"] };
  assert.match(on.schedule[0].cron, / \* \* [0-6]$/, "not weekly");
  for (const name of ["soak", "offline-match-soak"]) {
    assert.equal(jobs[name].if, undefined);
    assert.equal(jobs[name].needs, undefined);
  }
});

test("each night plays three seeds no other night plays, or the ones it was given, and a failure names them", () => {
  const workflow = loadWorkflow("soak.yml");
  const choose = stepIn(workflow, "Choose tonight's seeds").step.run ?? "";
  const dir = mkdtempSync(path.join(tmpdir(), "soak-seeds-"));
  try {
    const seedsOn = (day: number, given = "") => {
      const out = path.join(dir, `env-${day}-${given.length}`);
      const { status, stderr } = spawnSync("bash", ["-e", "-c", `date() { echo ${day * 86400 + 12345}; }\n${choose}`], { env: { ...process.env, SEEDS: given, GITHUB_ENV: out }, encoding: "utf8" });
      assert.equal(status, 0, stderr);
      return /^SEEDS=(.+)$/m.exec(readFileSync(out, "utf8"))![1].split(" ");
    };
    const nights = Array.from({ length: 10 }, (_, i) => seedsOn(20800 + i));
    assert.ok(nights.every((seeds) => seeds.length === 3 && seeds.every((s) => /^[1-9]\d*$/.test(s))));
    assert.equal(new Set(nights.flat()).size, 30, "a seed was played twice");
    assert.deepEqual(seedsOn(20800, "7 31"), ["7", "31"]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  const play = workflow.jobs.soak.steps?.find((s) => s.name === "Play");
  assert.match(play?.run ?? "", /for seed in \$SEEDS; do/);
  assert.equal(play?.env?.SEEDS, undefined, "a value set here hides the night's own seeds");
  const report = workflow.jobs.soak.steps?.find((s) => s.name === "Report the failure to the tracker");
  assert.match(report?.run ?? "", /gh workflow run soak\.yml -f minutes=\$MINUTES -f seeds=\\"\$SEEDS\\"/);
});
