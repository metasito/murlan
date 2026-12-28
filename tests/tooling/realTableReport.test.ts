import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const REPORT = fileURLToPath(new URL("../../tools/ci/real-table/report.mjs", import.meta.url));
const lines = (rows: object[]) => rows.map((r) => JSON.stringify(r)).join("\n");

test("a run whose thread sampler stopped early is left out of CPU and memory, and the line says so", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "real-table-"));
  const moment = [
    { k: "moment", phase: "start", name: "deal", round: 1, t: 0, wall: 10_000 },
    { k: "moment", phase: "end", name: "deal", round: 1, t: 2000, wall: 12_000 },
  ];
  const sample = (wall: number, cpu: number) => ({ wall, pid: 1, name: "app", footprintMb: 100, wakeups: 0, threads: { "a#1": [cpu, 0] } });
  const run = (n: number, samples: object[]) => {
    writeFileSync(path.join(dir, `ios.${n}.ndjson`), lines(moment));
    writeFileSync(path.join(dir, `ios.${n}.threads.ndjson`), lines(samples));
  };
  try {
    run(1, [sample(10_000, 0), sample(12_000, 1000)]);
    run(2, [sample(10_000, 0), sample(10_400, 0)]);
    const row = execFileSync(process.execPath, [REPORT, dir], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] })
      .split("\n")
      .find((l) => l.startsWith("ios | deal"))!
      .split(" | ");
    assert.deepEqual([row[9], row[11]], ["50", "100"]);
    assert.match(row[12], /sampler stopped early: 1\)$/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
