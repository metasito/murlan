// tests/tooling/perfFromBench.test.ts — a device bench run becomes manifest
// evidence in one command, or refuses: the android-mid and iphone-60 rows had
// a probe and a manifest schema but nothing joining them, so they had no
// numbers. A bridge that mints evidence from a holed or mislabelled run would
// be worse than the gap.
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { frameSummary, manifestFromBench } from "../../scripts/bench/perf-from-bench.mjs";
import { renderPrTable, validateManifest } from "../../scripts/bench/perf-manifest.mjs";

const SESSION = "s1";
let seq = 0;
const batch = (rows: object[], dropped = 0) => [
  { session: SESSION, seq: ++seq, k: "batch", n: rows.length, dropped },
  ...rows.map((r) => ({ session: SESSION, seq, ...r })),
];

function run({ dts = [16.7, 16.7, 33.4, 16.7, 50.1, 16.7], dev = false, dropped = 0, scenario = "sustained" } = {}) {
  seq = 0;
  return [
    ...batch([{ k: "build", t: 0, dev, scriptURL: dev ? "http://localhost:8081/index.bundle" : "file:///app/main.jsbundle" }]),
    ...batch([{ k: "scenario", t: 1, name: scenario, phase: "start" }]),
    ...batch(dts.map((dt, i) => ({ k: "frame", t: 10 + i * dt, dt })), dropped),
    ...batch([{ k: "scenario", t: 999, name: scenario, phase: "end" }]),
  ];
}

const options = {
  row: "android-mid",
  rigLabel: "Pixel 8, Android 15",
  baseSha: "9487b3d4",
  headSha: "0123456789abcdef0123456789abcdef01234567",
  scenarios: ["sustained"],
};

describe("frameSummary", () => {
  test("percentiles are nearest-rank and a missed refresh is a dropped frame", () => {
    const s = frameSummary([16.7, 16.7, 16.7, 33.4, 50.1], 60);
    assert.equal(s.frames, 5);
    assert.equal(s.p50, 16.7);
    assert.equal(s.p95, 50.1);
    assert.equal(s.p99, 50.1);
    assert.equal(s.worst, 50.1);
    // 33.4 ms spans two refreshes (one dropped), 50.1 spans three (two dropped).
    assert.equal(s.droppedFrames, 3);
  });

  test("jitter around one period drops nothing, and no rate means no count", () => {
    assert.equal(frameSummary([16.7, 17.5, 15.9, 20], 60).droppedFrames, 0);
    assert.throws(() => frameSummary([16.7], 0), /refresh rate unknown/);
    assert.throws(() => frameSummary([], 60), /no frame samples/);
  });
});

describe("manifestFromBench", () => {
  test("a completed release run becomes a valid manifest carrying its summary", () => {
    const manifest = manifestFromBench(run(), options);
    assert.deepEqual(validateManifest(manifest), []);
    assert.equal(manifest.row, "android-mid");
    assert.equal(manifest.rig.kind, "device");
    assert.deepEqual(manifest.throttle, { cpu: 1, network: "unthrottled" });
    assert.equal(manifest.rawSamples["frameMs:sustained"].length, 6);
    assert.equal(manifest.frameSummary.sustained.droppedFrames, 3);
    const table = renderPrTable(manifest);
    assert.match(table, /frameMs:sustained/);
    assert.match(table, /sustained: 3 dropped frames/);
  });

  test("a duplicated batch is read once, not twice", () => {
    const rows = run();
    const duplicated = [...rows, ...rows.slice(4, 11)];
    const manifest = manifestFromBench(duplicated, options);
    assert.equal(manifest.rawSamples["frameMs:sustained"].length, 6);
  });

  test("refuses a row that is not in the matrix and a scenario that never ran", () => {
    assert.throws(() => manifestFromBench(run(), { ...options, row: "pixel-8" }), /not a device-matrix row/);
    assert.throws(() => manifestFromBench(run(), { ...options, scenarios: ["dealBurst"] }), /dealBurst: no completed run/);
  });

  test("refuses dropped rows and a dev build labelled release", () => {
    assert.throws(() => manifestFromBench(run({ dropped: 12 }), options), /dropped 12 rows/);
    assert.throws(() => manifestFromBench(run({ dev: true }), options), /cannot be labelled release/);
    const debug = manifestFromBench(run({ dev: true }), { ...options, buildType: "debug" });
    assert.equal(debug.buildType, "debug");
  });

  test("a web row with no reported refresh refuses rather than guessing one", () => {
    assert.throws(
      () => manifestFromBench(run(), { ...options, row: "web-mobile", rigKind: "browser" }),
      /refresh rate unknown/,
    );
    const withHz = manifestFromBench(run(), { ...options, row: "web-mobile", rigKind: "browser", hz: 60 });
    assert.equal(withHz.frameSummary.sustained.hz, 60);
  });
});
