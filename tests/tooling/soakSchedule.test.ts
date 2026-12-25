// What soak.yml plays on a given night: seeds of its own, and nothing on a commit it has already passed.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { loadWorkflow, stepIn } from "../helpers/workflow.ts";
import { unchangedSinceGreen } from "../../tools/ci/unchanged-since-green.mjs";

const HOUR = 60 * 60 * 1000;
const START = Date.parse("2026-12-01T03:23:00Z");
const run = (at: number, conclusion: string | undefined, sha = "a") => ({ sha, createdAt: new Date(at).toISOString(), conclusion: () => conclusion });

test("a night is excused only by a pass of the same commit", () => {
  const now = START + 24 * HOUR;
  const table: [string, ReturnType<typeof run>[], boolean][] = [
    ["passed", [run(START, "success")], true],
    ["another commit passed", [run(START, "success", "b")], false],
    ["failed", [run(START, "failure"), run(START - 24 * HOUR, "success")], false],
    ["cancelled", [run(START, "cancelled"), run(START - 24 * HOUR, "success")], false],
    ["the job is gone or renamed", [run(START, undefined)], false],
    ["no run at all", [], false],
    ["skipped over a pass", [run(START, "skipped"), run(START - 24 * HOUR, "success")], true],
    ["skipped over a failure", [run(START, "skipped"), run(START - 24 * HOUR, "failure")], false],
  ];
  for (const [name, runs, excused] of table) assert.equal(unchangedSinceGreen(runs, "a", now), excused, name);
});

test("on a commit that never changes it still plays within every week, however late GitHub starts a night", () => {
  for (const lateness of [() => 0, () => 20 * HOUR, (night: number) => (night % 2 ? 20 * HOUR : 0), (night: number) => (night % 6 ? 0 : 20 * HOUR)]) {
    const runs: ReturnType<typeof run>[] = [];
    const played: number[] = [];
    for (let night = 0; night < 60; night++) {
      const now = START + night * 24 * HOUR + lateness(night);
      const excused = unchangedSinceGreen(runs, "a", now);
      if (!excused) played.push(now);
      runs.unshift(run(now, excused ? "skipped" : "success"));
    }
    assert.ok(played.length >= 9 && played.length <= 13, `played ${played.length} of 60 nights`);
    for (const [i, at] of played.entries()) if (i > 0) assert.ok(at - played[i - 1] <= 7 * 24 * HOUR, `silent for ${(at - played[i - 1]) / HOUR / 24} days`);
  }
});

test("soak.yml asks about the job it would skip, and plays unless the answer is a plain yes", () => {
  const { jobs } = loadWorkflow("soak.yml");
  const asked = /unchanged-since-green\.mjs soak\.yml "([^"]+)"/.exec(jobs.unchanged.steps?.map((s) => s.run ?? "").join("\n") ?? "")?.[1];
  assert.equal(asked, jobs.soak.name);
  assert.equal(jobs.unchanged.if, "github.event_name == 'schedule'", "a run someone asked for must play");
  assert.equal(jobs.unchanged.permissions?.actions, "read");
  assert.equal(jobs.soak.needs, "unchanged");
  assert.equal(jobs.soak.if, "${{ !cancelled() && needs.unchanged.outputs.unchanged != 'true' }}");
  assert.equal(jobs["offline-match-soak"].if, undefined);
  assert.equal(jobs["offline-match-soak"].needs, undefined);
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
