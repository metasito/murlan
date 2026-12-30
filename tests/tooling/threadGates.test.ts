import { test } from "node:test";
import assert from "node:assert/strict";
import { GATES, burstStalls, medianHz, verdict } from "../../scripts/bench/diagnostics-verdict.mjs";

type Row = { k: string; t: number; [key: string]: unknown };

const frames = (from: number, to: number, dt: number): Row[] => {
  const out: Row[] = [];
  for (let t = from + dt; t <= to; t += dt) out.push({ k: "frame", t, dt });
  return out;
};

const at = (rows: Row[], t: number, dt: number): Row[] => {
  const i = rows.findIndex((r) => r.k === "frame" && r.t >= t);
  return rows.map((r, j) => (j === i ? { ...r, dt } : r));
};

interface ThrowOpts {
  throws?: number;
  unframed?: number[];
  late?: number[];
  lateBy?: number;
  stall?: { throw: number; at: number; k: "frame" | "jsLag"; dt?: number };
  ticks?: number;
}

function throwRows({ throws = 10, unframed = [], late = [], lateBy = 400, stall, ticks = 80 }: ThrowOpts = {}): Row[] {
  return Array.from({ length: throws }, (_, i) => {
    const t = 1000 + i * 2000;
    let own: Row[] = unframed.includes(i) ? [] : frames(late.includes(i) ? t + lateBy : t, t + 1300, 8);
    const dt = stall?.dt ?? 40;
    if (stall?.throw === i && stall.k === "frame") own = at(own, t + stall.at, dt);
    if (stall?.throw === i && stall.k === "jsLag") own.push({ k: "jsLag", t: t + stall.at, dt });
    return [{ k: "throw", t }, ...own, { k: "jsTicks", t: t + 1301, n: ticks }];
  }).flat();
}

test("medianHz is the median of each second's median frame rate", () => {
  const rows = [
    { k: "frame", t: 100, dt: 10 }, { k: "frame", t: 200, dt: 10 }, { k: "frame", t: 300, dt: 20 },
    { k: "frame", t: 1100, dt: 20 }, { k: "frame", t: 1200, dt: 20 }, { k: "frame", t: 1300, dt: 10 },
    { k: "frame", t: 2100, dt: 5 }, { k: "frame", t: 2200, dt: 5 }, { k: "frame", t: 2300, dt: 5 },
    { k: "jsLag", t: 2400, dt: 1 },
  ];
  assert.equal(medianHz(rows), 100);
  assert.ok(Number.isNaN(medianHz([{ k: "jsLag", t: 1, dt: 50 }])));
});

test("medianHz averages the two middles of an even count, within a second and across seconds", () => {
  assert.equal(medianHz([{ k: "frame", t: 100, dt: 10 }, { k: "frame", t: 200, dt: 8 }]), 112.5);
  assert.equal(medianHz([{ k: "frame", t: 100, dt: 10 }, { k: "frame", t: 1100, dt: 8 }]), 112.5);
});

test("throwStalls passes ten throws at 125 Hz with no stall, and reports medianHz", () => {
  const r = GATES.throwStalls(throwRows());
  assert.equal(r.pass, true);
  assert.deepEqual(r.metrics, { throws: 10, stalls: 0, framed: 1, jsTicks: 800, medianHz: 125, hitchesPerSecond: 0 });
});

const THROW_CASES: [what: string, opts: ThrowOpts, metric: "stalls" | "throws" | "framed" | "jsTicks", value: number, pass: boolean][] = [
  ["fails one UI stall 300 ms after a throw", { stall: { throw: 4, at: 300, k: "frame" } }, "stalls", 1, false],
  ["fails one JS stall 300 ms after a throw", { stall: { throw: 4, at: 300, k: "jsLag" } }, "stalls", 1, false],
  ["fails a UI stall from 496 ms to 696 ms after its throw", { stall: { throw: 4, at: 696, k: "frame", dt: 200 } }, "stalls", 1, false],
  ["fails a JS stall from before the throw to 700 ms after it", { stall: { throw: 4, at: 700, k: "jsLag", dt: 750 } }, "stalls", 1, false],
  ["fails a UI stall straddling the throw", { stall: { throw: 4, at: 16, k: "frame" } }, "stalls", 1, false],
  ["passes a stall starting 1224 ms after its throw, outside the throw's 1200 ms", { stall: { throw: 4, at: 1264, k: "frame" } }, "stalls", 0, true],
  ["fails nine throws", { throws: 9 }, "throws", 9, false],
  ["fails when one throw of ten recorded no frames", { unframed: [5] }, "framed", 0.9, false],
  ["fails one window whose frames begin 400 ms late: it is not framed", { late: [5] }, "framed", 0.9, false],
  ["passes a window whose frames begin 100 ms late: it is still framed", { late: [5], lateBy: 100 }, "framed", 1, true],
  ["fails a run with no JS ticks", { ticks: 0 }, "jsTicks", 0, false],
];
for (const [what, opts, metric, value, pass] of THROW_CASES) {
  test(`throwStalls ${what}`, () => {
    const r = GATES.throwStalls(throwRows(opts));
    assert.equal(r.metrics[metric], value);
    assert.equal(r.pass, pass);
  });
}

test("a frame with no interval is not a frame to burstStalls' fast share", () => {
  const rows = [...frames(0, 248, 8), { k: "frame", t: 400, dt: null }];
  assert.deepEqual(burstStalls(rows), { stalls: 0, fastShare: 1, frames: 31, jsTicks: 0 });
});

const RELEASE = { k: "build", t: 0, dev: false, scriptURL: "file:///var/containers/Bundle/Application/X/murlan.app/main.jsbundle" };
const bracket = (name: string, inner: Row[], build: object = RELEASE, batch: object[] = []) => [
  ...batch.map((b) => ({ session: "s", ...b })),
  { session: "s", ...build },
  { session: "s", k: "scenario", t: 0, name, phase: "start" },
  ...inner.map((r) => ({ session: "s", ...r })),
  { session: "s", k: "scenario", t: 60000, name, phase: "end", error: null },
];

test("the throws' gate is unrun on a Debug build, and fails on a dropped row", () => {
  const runs = { throwStalls: throwRows() };
  for (const [name, rows] of Object.entries(runs)) {
    assert.equal(verdict(bracket(name, rows), name)?.pass, true, name);
    const debug = verdict(bracket(name, rows, { ...RELEASE, dev: true }), name);
    assert.equal(debug?.pass, null, name);
    assert.equal(debug?.metrics.unrun, "dev JS", name);
    const dropped = verdict(bracket(name, rows, RELEASE, [{ k: "batch", n: 1, dropped: 1 }]), name);
    assert.equal(dropped?.pass, false, name);
    assert.equal(dropped?.metrics.dropped, 1, name);
  }
});
