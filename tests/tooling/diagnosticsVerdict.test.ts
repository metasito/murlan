import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import http from "node:http";
import path from "node:path";
import type { AddressInfo } from "node:net";
import { createCollector } from "../../scripts/diagnostics-collector.mjs";
import { burstStalls, flingerUnderruns, flingerVerdict, hitches, meanHz, verdict } from "../../scripts/diagnostics-verdict.mjs";

const RELEASE = { k: "build", t: 0, dev: false, scriptURL: "file:///var/containers/Bundle/Application/X/murlan.app/main.jsbundle" };

const bracket = (session: string, name: string, inner: object[], error: string | null = null, build: object | null = RELEASE) => [
  ...(build ? [{ session, ...build }] : []),
  { session, k: "scenario", t: 0, name, phase: "start" },
  ...inner.map((r) => ({ session, ...r })),
  { session, k: "scenario", t: 5000, name, phase: "end", error },
];

test("the collector appends a batch line and every posted row as NDJSON", async () => {
  const file = path.join(mkdtempSync(path.join(tmpdir(), "murlan-collector-")), "run.ndjson");
  const server = createCollector(file).listen(0);
  await new Promise((r) => server.once("listening", r));
  const { port } = server.address() as AddressInfo;
  const body = JSON.stringify({ session: "s1", seq: 0, dropped: 2, rows: [{ k: "frame", t: 1, dt: 16 }] });
  const res = await fetch(`http://127.0.0.1:${port}/log`, { method: "POST", body });
  server.close();
  assert.equal(res.status, 200);
  const lines = readFileSync(file, "utf8").trim().split("\n").map((l) => JSON.parse(l));
  assert.deepEqual(lines, [
    { session: "s1", seq: 0, k: "batch", n: 1, dropped: 2 },
    { session: "s1", seq: 0, k: "frame", t: 1, dt: 16 },
  ]);
});

async function post(maxFile: number | undefined, body: string) {
  const file = path.join(mkdtempSync(path.join(tmpdir(), "murlan-collector-")), "run.ndjson");
  const server = createCollector(file, maxFile === undefined ? undefined : { maxFile }).listen(0);
  await new Promise((r) => server.once("listening", r));
  const { port } = server.address() as AddressInfo;
  const res = await fetch(`http://127.0.0.1:${port}/log`, { method: "POST", body }).catch(() => null);
  server.close();
  return { status: res?.status ?? 0, file };
}

const RESETS_BEFORE_413 = process.platform === "win32" && "Windows resets the socket on the refusal and drops the 413 the client has not read yet";

test("the collector refuses a body over 1 MiB with 413 and writes nothing", { skip: RESETS_BEFORE_413 }, async () => {
  const rows = [{ k: "x", pad: "a".repeat(1024 * 1024) }];
  const { status, file } = await post(undefined, JSON.stringify({ session: "s", seq: 0, rows }));
  assert.equal(status, 413);
  assert.equal(existsSync(file), false);
});

test("the collector counts streamed bytes too, with no Content-Length to go by", { skip: RESETS_BEFORE_413 }, async () => {
  const file = path.join(mkdtempSync(path.join(tmpdir(), "murlan-collector-")), "run.ndjson");
  const server = createCollector(file).listen(0);
  await new Promise((r) => server.once("listening", r));
  const { port } = server.address() as AddressInfo;
  const status = await new Promise<number>((resolve) => {
    const req = http.request({ port, method: "POST", path: "/log", headers: { "content-type": "application/json" } }, (res) => {
      resolve(res.statusCode ?? 0);
      res.resume();
    });
    req.on("error", () => {});
    req.write('{"rows":[{"p":"' + "é".repeat(600 * 1024));
    req.write("é".repeat(600 * 1024) + '"}]}');
    req.end();
  });
  server.close();
  assert.equal(status, 413);
  assert.equal(existsSync(file), false);
});

test("the collector refuses rows that are not an array of objects", async () => {
  for (const rows of [undefined, "x", { a: 1 }, [1], [null], [[]]]) {
    const { status, file } = await post(undefined, JSON.stringify({ session: "s", seq: 0, rows }));
    assert.equal(status, 400, JSON.stringify(rows));
    assert.equal(existsSync(file), false);
  }
});

test("the collector answers 507 once the file would pass its cap", async () => {
  const body = JSON.stringify({ session: "s", seq: 0, rows: [{ k: "frame" }] });
  const { status, file } = await post(10, body);
  assert.equal(status, 507);
  assert.equal(existsSync(file), false);
});

const FIVE_SECONDS = Array.from({ length: 313 }, (_, i) => ({ k: "frame", t: i * 16, dt: 16 }));

test("a verdict reads its own scenario's bracket in the newest session only", () => {
  const rows = [...bracket("old", "idle", FIVE_SECONDS), ...bracket("new", "idle", [])];
  assert.equal(verdict(rows, "idle")?.pass, false);
  assert.equal(verdict(rows, "idle")?.metrics.frames, 0);
});

test("no bracket, an unfinished bracket, or an unknown scenario is no verdict", () => {
  assert.equal(verdict([], "idle"), null);
  assert.equal(verdict(bracket("s", "idle", []).slice(0, 2), "idle"), null);
  assert.equal(verdict(bracket("s", "nope", []), "nope"), null);
});

test("a scenario that threw, or rows the phone dropped, fail whatever the gate said", () => {
  assert.equal(verdict(bracket("s", "idle", FIVE_SECONDS), "idle")?.pass, true);
  assert.equal(verdict(bracket("s", "idle", FIVE_SECONDS, "Error: boom"), "idle")?.pass, false);
  const dropped = [{ session: "s", k: "batch", n: 1, dropped: 3 }, ...bracket("s", "idle", FIVE_SECONDS)];
  assert.equal(verdict(dropped, "idle")?.pass, false);
  assert.equal(verdict(dropped, "idle")?.metrics.dropped, 3);
});

test("a verdict stands only on a Release build with an embedded bundle; anything else is unrun, with its metrics", () => {
  const on = (build: object | null) => verdict(bracket("s", "idle", FIVE_SECONDS, null, build), "idle");
  assert.equal(on(RELEASE)?.pass, true);
  assert.equal(on({ ...RELEASE, scriptURL: "assets://index.android.bundle" })?.pass, true);
  for (const build of [null, { ...RELEASE, dev: true }, { ...RELEASE, scriptURL: "http://192.168.1.5:8081/index.bundle?platform=ios" }, { ...RELEASE, scriptURL: null }]) {
    const v = on(build);
    assert.equal(v?.pass, null);
    assert.equal(v?.metrics.frames, 313);
    assert.equal(typeof v?.metrics.unrun, "string");
  }
});

function soakRows(opts: { minutes: number; mbPerMin: number; lateSteps?: number; state?: string; playsPerMin?: number; rate?: number; name?: string }) {
  const rows: object[] = [];
  const end = opts.minutes * 60000;
  for (let t = 0; t <= end; t += 10000) {
    const late = opts.lateSteps && t > end / 2 && t % 60000 === 0 ? 30 : 0;
    rows.push({ k: "engine", t, state: opts.state ?? "running", audioMs: t * (opts.rate ?? 1) + 5 + late, plays: 0 });
    rows.push({ k: "footprint", t, mb: 150 + (opts.mbPerMin * t) / 60000 });
  }
  const plays = Math.round(opts.minutes * (opts.playsPerMin ?? 50));
  for (let i = 0; i < plays; i++) rows.push({ k: "play", t: (i * end) / plays, id: "turn", at: (i * end) / plays, bus: "sfx", dropped: false, lead: 0 });
  const name = opts.name ?? "soak";
  return [
    { session: "s", k: "build", t: 0, dev: false, scriptURL: "assets://index.android.bundle" },
    { session: "s", k: "scenario", t: 0, name, phase: "start" },
    ...rows.map((r) => ({ session: "s", ...r })),
    { session: "s", k: "scenario", t: end, name, phase: "end", error: null },
  ];
}

test("a flat half-hour soak passes, and so does one whose audio clock runs 1% fast", () => {
  assert.equal(verdict(soakRows({ minutes: 30, mbPerMin: 0.2 }), "soak")?.pass, true);
  assert.equal(verdict(soakRows({ minutes: 30, mbPerMin: 0.2, rate: 1.01 }), "soak")?.pass, true);
});

test("the smoke passes a running clock, and fails a clock that stands still as 'no audio device'", () => {
  assert.equal(verdict(soakRows({ minutes: 1, mbPerMin: 0, name: "smoke" }), "smoke")?.pass, true);
  const still = verdict(soakRows({ minutes: 1, mbPerMin: 0, rate: 0, name: "smoke" }), "smoke");
  assert.equal(still?.pass, false);
  assert.equal(still?.metrics.error, "no audio device");
  assert.equal(verdict(soakRows({ minutes: 1, mbPerMin: 0, state: "suspended", name: "smoke" }), "smoke")?.pass, false);
});

test("a soak that left the screen twice passes on its active half-hour; without the pause rows the same data fails", () => {
  const MIN = 60000;
  const gaps = [[10 * MIN, 45 * MIN], [20 * MIN, 600 * MIN]];
  const shift = (t: number) => gaps.reduce((n, [from, len]) => n + (t >= from ? len : 0), 0);
  const base = soakRows({ minutes: 30, mbPerMin: 0.2 }) as { session: string; k: string; t: number }[];
  const rows = base.map((r) => ({ ...r, t: r.t + shift(r.t) }));
  const pauses = gaps.map(([from, len]) => ({ session: "s", k: "soakPause", t: from + shift(from - 1), resumedAt: from + shift(from - 1) + len }));
  const v = verdict([...rows.slice(0, 2), ...pauses, ...rows.slice(2)], "soak");
  assert.equal(v?.pass, true);
  assert.equal(v?.metrics.pauses, 2);
  assert.ok(Math.abs((v?.metrics.minutes as number) - 30) < 0.01);
  assert.equal(verdict(rows, "soak")?.pass, false);
});

const FLINGER = (partial: number, empty: number) =>
  `Output thread 0x7b2c type 0 (MIXER):\n  Normal mixer raw underrun counters: partial=${partial} empty=${empty}\nOutput thread 0x7b40 type 0 (MIXER):\n  Normal mixer raw underrun counters: partial=1 empty=0\n`;

test("underruns are summed over every output thread, and a dump without the counters is no reading", () => {
  assert.equal(flingerUnderruns(FLINGER(3, 4)), 8);
  assert.equal(flingerUnderruns("Output thread 0x7b2c type 0 (MIXER):\n  Standby: no\n"), null);
  assert.equal(flingerVerdict(FLINGER(3, 4), FLINGER(20, 30)).pass, true);
  assert.equal(flingerVerdict(FLINGER(3, 4), FLINGER(40, 40)).pass, false);
  assert.equal(flingerVerdict(FLINGER(3, 4), "no counters").pass, false);
});

test("a soak fails on a 2 MB/min leak, growing lag jumps, a stopped context, too few plays, or too short a run", () => {
  assert.equal(verdict(soakRows({ minutes: 30, mbPerMin: 2 }), "soak")?.pass, false);
  assert.equal(verdict(soakRows({ minutes: 30, mbPerMin: 0.2, lateSteps: 1 }), "soak")?.pass, false);
  assert.equal(verdict(soakRows({ minutes: 30, mbPerMin: 0.2, state: "suspended" }), "soak")?.pass, false);
  assert.equal(verdict(soakRows({ minutes: 30, mbPerMin: 0.2, playsPerMin: 20 }), "soak")?.pass, false);
  assert.equal(verdict(soakRows({ minutes: 10, mbPerMin: 0.2 }), "soak")?.pass, false);
});

const LATENCY = { k: "latency", t: 0, outputMs: 8, ioMs: 5, inputMs: 10 };
const run = (name: string, inner: object[]) => bracket("d", name, [LATENCY, ...inner]);
const onset = (t: number, source: "app" | "mic" = "app") => ({ k: "onset", t, db: -20, source });

type Arm = { onsetMs?: number; drop?: number; ui?: number; js?: number; hz?: number; ticks?: number };

function arm(name: string, on: boolean, o: Arm = {}): object[] {
  const end = 1000 + 60 * 167 + 600;
  const rows: object[] = [{ k: "arm", t: 0, name, phase: "start" }];
  const dt = 1000 / (o.hz ?? 120);
  for (let t = 1000; t < end; t += dt) rows.push({ k: "frame", t, dt });
  for (let i = 0; i < 60; i++) {
    const t = 1000 + i * 167;
    rows.push({ k: "trigger", t, name: "tap" });
    if (!on) continue;
    rows.push({ k: "play", t, id: "select", at: t, bus: "sfx", dropped: false, lead: 10.5 });
    if (i !== o.drop) rows.push(onset(t + (o.onsetMs ?? 20)));
  }
  if (o.ui) rows.push({ k: "frame", t: o.ui, dt: 40 });
  if (o.js) rows.push({ k: "jsLag", t: o.js, dt: 40 });
  rows.push({ k: "jsTicks", t: end, n: o.ticks ?? 1200 }, { k: "arm", t: end + 1, name, phase: "end" });
  return rows;
}

const burst = (o: Arm) => verdict(run("tapBurst", [...arm("off", false), ...arm("on", true, o)]), "tapBurst");

test("tapBurst passes 60 taps heard in 30.5 ms at 120 Hz with no stall on either thread", () => {
  const v = burst({});
  assert.equal(v?.pass, true);
  assert.equal(v?.metrics.tapToHeardP90, 30.5);
});

test("tapBurst fails one silent tap, a UI stall, a JS stall, a 60 Hz burst, no JS ticks, a slow onset, or an onset before its tap", () => {
  assert.equal(burst({ drop: 17 })?.metrics.missing, 1);
  assert.equal(burst({ drop: 17 })?.pass, false);
  assert.equal(burst({ ui: 5000 })?.metrics.stalls, 1);
  assert.equal(burst({ ui: 5000 })?.pass, false);
  assert.equal(burst({ js: 5000 })?.pass, false);
  assert.equal(burst({ hz: 60 })?.pass, false);
  assert.equal(burst({ ticks: 0 })?.pass, false);
  assert.equal(burst({ onsetMs: 40 })?.pass, false);
  assert.equal(burst({ onsetMs: -30 })?.pass, false);
});

test("burstStalls merges a UI and a JS stall 60 ms apart into one, and keeps two 200 ms apart", () => {
  const rows = (gap: number) => [{ k: "frame", t: 1000, dt: 40 }, { k: "jsLag", t: 1000 + gap, dt: 40 }];
  assert.equal(burstStalls(rows(60)).stalls, 1);
  assert.equal(burstStalls(rows(200)).stalls, 2);
});

test("scheduledOnset judges the mic: passes a 10 ms bias, fails a 30 ms one, fails a missing onset, and reports the app track", () => {
  const rows = (err: number, n = 40) =>
    run("scheduledOnset", Array.from({ length: 40 }, (_, i) => {
      const at = 1000 + i * 1000;
      return [
        { k: "trigger", t: at, name: "scheduled" },
        { k: "play", t: at - 300, id: "turn", at, bus: "sfx", dropped: false, lead: 10.5 },
        onset(at - 10.5 + 2, "app"),
        ...(i < n ? [onset(at + err + 10, "mic")] : []),
      ];
    }).flat());
  const good = verdict(rows(10), "scheduledOnset");
  assert.equal(good?.pass, true);
  assert.equal(good?.metrics.appMedianErr, 2);
  assert.equal(verdict(rows(30), "scheduledOnset")?.pass, false);
  assert.equal(verdict(rows(10, 39), "scheduledOnset")?.pass, false);
});

test("captureProbe passes 20 heard sounds, and tells a capture that missed them from an engine that played none", () => {
  const rows = (plays: number, appHeard: number) =>
    run("captureProbe", Array.from({ length: 20 }, (_, i) => {
      const at = 1000 + i * 1500;
      return [
        { k: "trigger", t: at, name: "probe" },
        ...(i < plays ? [{ k: "play", t: at - 300, id: "turn", at, bus: "sfx", dropped: false, lead: 10 }] : []),
        ...(i < appHeard ? [onset(at + 5, "app")] : []),
      ];
    }).flat());
  assert.equal(verdict(rows(20, 20), "captureProbe")?.pass, true);
  const missed = verdict(rows(20, 2), "captureProbe");
  assert.deepEqual([missed?.pass, missed?.metrics.plays, missed?.metrics.appHeard], [false, 20, 2]);
  assert.equal(verdict(rows(0, 0), "captureProbe")?.metrics.plays, 0);
});

test("pulseCost passes a 5 ms cold fire and 0.3 ms warm ones, and fails a slow cold, a slow warm p90 or a short run", () => {
  const rows = (cold: number, warm: number, n = 20) =>
    run("pulseCost", [{ k: "pulseCost", t: 1, ms: cold, cold: true }, ...Array.from({ length: n }, (_, i) => ({ k: "pulseCost", t: 2 + i, ms: warm, cold: false }))]);
  assert.equal(verdict(rows(5, 0.3), "pulseCost")?.pass, true);
  assert.equal(verdict(rows(12, 0.3), "pulseCost")?.pass, false);
  assert.equal(verdict(rows(5, 2), "pulseCost")?.pass, false);
  assert.equal(verdict(rows(5, 0.3, 19), "pulseCost")?.pass, false);
});

test("hapticOnset passes 30 shakes 20 ms after their pulses, and fails a missing one or a slow p90", () => {
  const rows = (lag: (i: number) => number | null) =>
    run("hapticOnset", Array.from({ length: 30 }, (_, i) => {
      const t = 1000 + i * 1000;
      const l = lag(i);
      return [{ k: "trigger", t, name: "pulse" }, ...(l === null ? [] : [{ k: "shake", t: t + l, g: 0.05 }])];
    }).flat());
  assert.equal(verdict(rows(() => 20), "hapticOnset")?.pass, true);
  assert.equal(verdict(rows((i) => (i === 3 ? null : 20)), "hapticOnset")?.pass, false);
  assert.equal(verdict(rows((i) => (i < 5 ? 80 : 20)), "hapticOnset")?.pass, false);
});

type Gallery = { enterMs?: (shape: string) => number; calmEnterMs?: number; tableCalmMs?: number; periods?: number[]; stallAt?: number; period?: number; calmBlink?: boolean; calmOpacity?: number; skip?: number; tableRowAt?: number; hz?: number; enterDt?: number; dotSamples?: number; rounds?: boolean[]; blinkRounds?: number };

function gallery(o: Gallery = {}): object[] {
  const fixtures = [["turn", "pill"], ["whoStarts", "panel"], ["passed", "chip"], ["passFloat", "float"]] as const;
  const rows: object[] = [{ k: "gallery", t: 1, kinds: 4, fixtures: 4 }];
  let t = 100;
  let n = 0;
  for (const [round, reduced] of (o.rounds ?? [false, false, false, false, false, true]).entries()) {
    for (const [kind, shape] of fixtures) {
      rows.push({ k: "shown", t, kind, fixture: 0, reduced });
      const ms = reduced && o.calmEnterMs !== undefined ? o.calmEnterMs : o.enterMs?.(shape) ?? (shape === "pill" || shape === "panel" ? 163 : 104);
      const entrance = { k: "notice", t: t + 170, kind, shape, phase: "enter", ms, dt: ms === 0 ? 0 : o.enterDt ?? 1000 / (o.hz ?? 120) };
      if (n === o.tableRowAt) rows.push(entrance);
      if (reduced && o.tableCalmMs !== undefined) rows.push({ ...entrance, t: t + 900, kind: "passed", shape: "chip", ms: o.tableCalmMs, dt: 0 });
      if (n++ !== o.skip) rows.push({ ...entrance, src: "gallery" });
      for (let f = t; f < t + 1800; f += 1000 / (o.hz ?? 120)) rows.push({ k: "frame", t: f, dt: 1000 / (o.hz ?? 120) });
      if (kind === "turn" && !reduced && round < (o.blinkRounds ?? Infinity)) rows.push(...(o.periods?.slice(round * 2, round * 2 + 2) ?? [o.period ?? 906, o.period ?? 906]).map((period, i) => ({ k: "blink", t: t + 1000 + i * 900, kind, period })));
      if (kind === "turn" && reduced) {
        const samples = o.dotSamples ?? 19;
        for (let i = 0; i < samples; i++) rows.push({ k: "dot", t: t + 1850 - i * 100, kind, opacity: i === 9 ? o.calmOpacity ?? 1 : 1 });
        if (o.calmBlink) rows.push({ k: "blink", t: t + 1000, kind, period: 900 });
      }
      t += 1900;
    }
  }
  if (o.stallAt) rows.push({ k: "jsLag", t: o.stallAt, dt: 40 });
  rows.push({ k: "jsTicks", t, n: 3000 });
  return run("noticeGallery", rows);
}

test("noticeGallery passes entrances within a frame of 160 and 100 ms, a 906 ms blink, and a still dot under reduced motion", () => {
  const v = verdict(gallery(), "noticeGallery");
  assert.equal(v?.pass, true, JSON.stringify(v?.metrics));
  assert.equal(v?.metrics.moving, 20);
  assert.equal(v?.metrics.calm, 4);
});

test("noticeGallery fails a slow entrance, a stall, a slow blink, a blinking or dimmed dot under reduced motion, or a showing that never entered", () => {
  assert.equal(verdict(gallery({ enterMs: (s) => (s === "pill" ? 180 : s === "panel" ? 163 : 104) }), "noticeGallery")?.pass, false);
  assert.equal(verdict(gallery({ enterMs: (s) => (s === "float" ? 120 : s === "chip" ? 104 : 163) }), "noticeGallery")?.pass, false);
  assert.equal(verdict(gallery({ enterMs: () => 0 }), "noticeGallery")?.pass, false);
  const stalled = verdict(gallery({ stallAt: 5000 }), "noticeGallery");
  assert.equal(stalled?.metrics.stalls, 1);
  assert.equal(stalled?.pass, false);
  assert.equal(verdict(gallery({ period: 930 }), "noticeGallery")?.pass, false);
  assert.equal(verdict(gallery({ calmBlink: true }), "noticeGallery")?.pass, false);
  assert.equal(verdict(gallery({ calmOpacity: 0.25 }), "noticeGallery")?.pass, false);
  assert.equal(verdict(gallery({ dotSamples: 1 }), "noticeGallery")?.pass, false);
  const skipped = verdict(gallery({ skip: 6 }), "noticeGallery");
  assert.equal(skipped?.metrics.unseen, 1);
  assert.equal(skipped?.pass, false);
});

test("noticeGallery fails a wrong number of showings, fewer than five blink periods, or no calm dot sampled", () => {
  const passes = (o: Gallery) => verdict(gallery(o), "noticeGallery")?.pass;
  assert.equal(passes({ rounds: [false, false, false, false, true] }), false);
  assert.equal(passes({ rounds: [false, false, false, false, false, false, true] }), false);
  assert.equal(passes({ rounds: [false, false, false, false, false, true, true] }), false);
  assert.equal(passes({ blinkRounds: 2 }), false);
  assert.equal(passes({ blinkRounds: 3 }), true);
  assert.equal(passes({ dotSamples: 0 }), false);
});

test("noticeGallery holds an entrance to its finishing frame's own interval, at 60 Hz and on a quiet 60 Hz stretch of a 120 Hz run", () => {
  const late = (mark: number, panel: number) => (s: string) => (s === "pill" || s === "panel" ? panel : mark);
  const at60 = (ms: number, o: Gallery = { hz: 60 }) => verdict(gallery({ ...o, enterMs: late(ms, 166.7) }), "noticeGallery");
  assert.equal(at60(116.7)?.pass, true, JSON.stringify(at60(116.7)?.metrics));
  assert.equal(at60(133.4)?.pass, false);
  assert.equal(at60(116.7, { enterDt: 1000 / 60 })?.pass, true);
  assert.equal(at60(116.7, {})?.pass, false);
  assert.equal(at60(95)?.pass, false);
});

test("noticeGallery counts only a gallery fixture's own entrance: the table's notice of the same kind is not one", () => {
  const v = verdict(gallery({ skip: 6, tableRowAt: 6 }), "noticeGallery");
  assert.equal(v?.metrics.unseen, 1);
  assert.equal(v?.pass, false);
});

test("noticeGallery judges entrances on the gallery's own rows: a table chip shown at once under reduced motion is not one", () => {
  const v = verdict(gallery({ tableCalmMs: 0 }), "noticeGallery");
  assert.equal(v?.pass, true, JSON.stringify(v?.metrics));
});

test("noticeGallery fails the phone's calm round, where every gallery entrance landed whole on its first frame instead of fading in", () => {
  const v = verdict(gallery({ calmEnterMs: 0 }), "noticeGallery");
  assert.equal(v?.metrics.enter.pill.off, 160);
  assert.equal(v?.metrics.enter.chip.off, 100);
  assert.equal(v?.pass, false);
});

test("noticeGallery holds a blink to a frame per leg: the phone's ten periods at 74 Hz pass, a 30 ms slow median does not", () => {
  const phone = [902, 917, 917, 908, 909, 930, 922, 900, 923, 919];
  const at74 = (periods: number[]) => verdict(gallery({ hz: 1000 / 13.454, periods }), "noticeGallery");
  assert.equal(at74(phone)?.pass, true, JSON.stringify(at74(phone)?.metrics));
  assert.equal(at74(phone.map((p) => p + 14))?.pass, false);
});

test("musicSwitch passes steady music, and fails a 300 ms gap, a 2 s death, or music too quiet to judge", () => {
  const rows = (db: (t: number) => number) =>
    run("musicSwitch", [
      ...Array.from({ length: 40 }, (_, i) => ({ k: "trigger", t: 1000 + i * 3000, name: "switch" })),
      ...Array.from({ length: 2400 }, (_, i) => ({ k: "level", t: 1000 + i * 50, db: db(1000 + i * 50) })),
    ]);
  assert.equal(verdict(rows(() => -25), "musicSwitch")?.pass, true);
  assert.equal(verdict(rows((t) => (t >= 30000 && t < 30300 ? -60 : -25)), "musicSwitch")?.pass, false);
  assert.equal(verdict(rows((t) => (t >= 30000 && t < 32100 ? -60 : -25)), "musicSwitch")?.metrics.deaths, 1);
  assert.equal(verdict(rows(() => -45), "musicSwitch")?.pass, false);
});

type Sustained = { lowPower?: boolean; windows?: number; hz?: (i: number) => number; thermal?: (i: number) => number; maxFps?: number; noSys?: boolean; stallIn?: number };

function sustained(o: Sustained = {}): object[] {
  const rows: object[] = [];
  let cpuMs = 0;
  for (let i = 0; i < (o.windows ?? 4); i++) {
    const t0 = i * 30000;
    const hz = o.hz?.(i) ?? 120;
    rows.push({ k: "window", t: t0, i });
    for (let f = t0; f < t0 + 29800; f += 1000 / hz) rows.push({ k: "frame", t: f, dt: 1000 / hz });
    if (i === o.stallIn) rows.push({ k: "jsLag", t: t0 + 5000, dt: 60 });
    rows.push({ k: "jsTicks", t: t0 + 29900, n: 3500 });
    if (o.noSys) continue;
    for (let s = 0; s < 30; s++) {
      cpuMs += 250;
      rows.push({ k: "sys", t: t0 + s * 1000, thermal: o.thermal?.(i) ?? 0, battery: 0.9, charging: false, lowPower: o.lowPower ?? false, maxFps: o.maxFps ?? 120, cpuMs, gpuMb: 40 + i });
    }
  }
  return run("sustained", rows);
}

test("sustained passes a table that holds the display's rate for every window and stays cool", () => {
  const v = verdict(sustained(), "sustained");
  assert.equal(v?.pass, true, JSON.stringify(v?.metrics));
  assert.equal(v?.metrics.sys.maxThermal, 0);
  assert.equal(Math.round(v?.metrics.sys.cpuPctP50), 25);
  assert.equal(v?.metrics.sys.gpuMbMax, 43);
});

test("sustained fails the sag the felt pairs showed: 120 Hz in the first window and 82 Hz after", () => {
  const v = verdict(sustained({ hz: (i) => (i === 0 ? 120 : 82) }), "sustained");
  assert.equal(v?.pass, false);
  assert.ok(v!.metrics.sag > 0.3, JSON.stringify(v?.metrics));
});

test("sustained judges against the display's own ceiling: 60 Hz all the way passes on a 60 Hz phone, and 80 Hz fails on a 120 Hz one", () => {
  assert.equal(verdict(sustained({ hz: () => 60, maxFps: 60 }), "sustained")?.pass, true);
  assert.equal(verdict(sustained({ hz: () => 80 }), "sustained")?.pass, false);
});

test("sustained fails a serious thermal state, a stall in any window, too few windows, and a phone that reported no system state", () => {
  assert.equal(verdict(sustained({ thermal: (i) => (i === 3 ? 2 : 0) }), "sustained")?.pass, false);
  assert.equal(verdict(sustained({ stallIn: 2 }), "sustained")?.pass, false);
  assert.equal(verdict(sustained({ windows: 1 }), "sustained")?.pass, false);
  assert.equal(verdict(sustained({ noSys: true }), "sustained")?.pass, false);
});

test("every scenario's verdict carries the system summary its window recorded, and none when the phone sent none", () => {
  const sys = [{ k: "sys", t: 0, battery: 0.8, charging: false, thermal: 1, lowPower: true, maxFps: 120, cpuMs: 0, gpuMb: 10 }, { k: "sys", t: 1000, battery: 0.79, charging: false, thermal: 2, lowPower: true, maxFps: 120, cpuMs: 500, gpuMb: 12 }];
  const v = verdict(run("idle", [...sys, { k: "frame", t: 10, dt: 8.3 }]), "idle");
  assert.deepEqual(v?.metrics.sys, { samples: 2, maxFps: 120, maxThermal: 2, thermalAtEnd: 2, lowPower: true, charging: false, batteryDropPct: 1, cpuPctP50: 50, cpuPctP90: 50, gpuMbMax: 12 });
  assert.equal(verdict(run("idle", [{ k: "frame", t: 10, dt: 8.3 }]), "idle")?.metrics.sys, undefined);
});

test("sustained refuses a run under Low Power Mode, which caps a 120 Hz phone to 60 and lowers the ceiling the floor is read from", () => {
  const v = verdict(sustained({ lowPower: true, maxFps: 60, hz: () => 60 }), "sustained");
  assert.equal(v?.pass, false);
  assert.equal(v?.metrics.capped, true);
});

test("meanHz is frames over the time they took: one late frame in six reads 100 Hz where the median of medians says 120", () => {
  const frames = Array.from({ length: 600 }, (_, i) => ({ k: "frame", t: i, dt: i % 6 === 0 ? 25 : 8.33 }));
  assert.ok(meanHz(frames) < 100, String(meanHz(frames)));
  assert.ok(Number.isNaN(meanHz([])));
});

test("hitches counts a frame that missed its refresh between steady neighbours, and not a stretch at a lower rate", () => {
  const steady = (n: number, dt: number) => Array.from({ length: n }, () => ({ k: "frame", dt }));
  const one = [...steady(20, 8.33), { k: "frame", dt: 25 }, ...steady(20, 8.33)];
  assert.equal(hitches(one).count, 1);
  assert.equal(hitches(steady(60, 12.5)).count, 0);
  assert.equal(hitches([...steady(20, 12.5), { k: "frame", dt: 50 }, ...steady(20, 12.5)]).count, 0);
});

test("a rest run whose lamp makes one frame in six late fails, though every second's median frame is on time", () => {
  const half = (name: string, pair: number, t0: number, late: boolean) => [
    { k: "half", t: t0, name, pair },
    ...Array.from({ length: 1800 }, (_, i) => ({ k: "frame", t: t0 + 1 + i * 8.33, dt: late && i % 6 === 0 ? 25 : 8.33 })),
    { k: "jsTicks", t: t0 + 1, n: 100 },
  ];
  const rows = (late: boolean) => run("restCost", [0, 1, 2, 3].flatMap((p) => [...half("frozen", p, p * 40000, false), ...half("swaying", p, p * 40000 + 20000, late)]));
  assert.equal(verdict(rows(false), "restCost")?.pass, true);
  assert.equal(verdict(rows(true), "restCost")?.pass, false);
});

test("a batch the PC never received fails the scenario it fell in, and batches that arrive out of order are put back before the bracket is cut", () => {
  const at = (seq: number, rows: object[]) => [{ session: "s", seq, k: "batch", n: rows.length, dropped: 0 }, ...rows.map((r) => ({ session: "s", seq, ...r }))];
  const send = (skip?: number, swap = false) => {
    const batches = [
      at(0, [RELEASE, { k: "scenario", t: 0, name: "idle", phase: "start" }]),
      at(1, FIVE_SECONDS.slice(0, 100)),
      at(2, FIVE_SECONDS.slice(100, 200)),
      at(3, FIVE_SECONDS.slice(200)),
      at(4, [{ k: "scenario", t: 5000, name: "idle", phase: "end", error: null }]),
    ].filter((_, i) => i !== skip);
    return (swap ? [batches[0], batches[4], batches[3], batches[1], batches[2]] : batches).flat();
  };
  assert.equal(verdict(send(), "idle")?.pass, true);
  assert.equal(verdict(send(undefined, true), "idle")?.pass, true);
  const lost = verdict(send(2), "idle");
  assert.equal(lost?.pass, false);
  assert.deepEqual(lost?.metrics.lostBatches, [2]);
});

test("a median ignores a value that is not a number instead of letting the sort order garbage", () => {
  const plays = [10, NaN, 30, 20, NaN].map((lead) => ({ k: "play", t: 0, id: "x", at: 0, bus: "b", dropped: false, lead }));
  const rows = run("landingSync", [...plays, { k: "trigger", t: 10, name: "flightContact" }]);
  assert.equal(Number.isNaN(verdict(rows, "landingSync")?.metrics.lead as number), false);
});

test("a batch the phone sent twice because the first answer was lost counts once", () => {
  const at = (seq: number, rows: object[]) => [{ session: "s", seq, k: "batch", n: rows.length, dropped: 0 }, ...rows.map((r) => ({ session: "s", seq, ...r }))];
  const first = at(0, [RELEASE, { k: "scenario", t: 0, name: "idle", phase: "start" }]);
  const frames = at(1, FIVE_SECONDS);
  const end = at(2, [{ k: "scenario", t: 5000, name: "idle", phase: "end", error: null }]);
  const v = verdict([...first, ...frames, ...frames, ...end], "idle");
  assert.equal(v?.metrics.frames, 313);
  assert.equal(v?.pass, true);
});

test("rows the phone's native buffer gave up, or a capture that ended under the run, fail the scenario instead of reading as silence", () => {
  const base = FIVE_SECONDS;
  assert.equal(verdict(bracket("s", "idle", [...base, { k: "nativeDropped", t: 10, n: 2000 }]), "idle")?.metrics.nativeDropped, 2000);
  assert.equal(verdict(bracket("s", "idle", [...base, { k: "nativeDropped", t: 10, n: 2000 }]), "idle")?.pass, false);
  const stopped = verdict(bracket("s", "idle", [...base, { k: "captureStopped", t: 10, error: "interrupted" }]), "idle");
  assert.equal(stopped?.pass, false);
  assert.deepEqual(stopped?.metrics.captureStopped, ["interrupted"]);
});

function deals(o: { n?: number; hz?: number; stallIn?: number; noSys?: boolean } = {}): object[] {
  const rows: object[] = [];
  for (let i = 0; i < (o.n ?? 10); i++) {
    const t0 = i * 2000;
    rows.push({ k: "window", t: t0, i });
    for (let f = t0; f < t0 + 1300; f += 1000 / (o.hz ?? 120)) rows.push({ k: "frame", t: f, dt: 1000 / (o.hz ?? 120) });
    if (i === o.stallIn) rows.push({ k: "jsLag", t: t0 + 400, dt: 60 });
    rows.push({ k: "jsTicks", t: t0 + 1300, n: 150 });
    if (!o.noSys) rows.push({ k: "sys", t: t0 + 1, battery: 0.9, charging: false, thermal: 0, lowPower: false, maxFps: 120, cpuMs: i * 100, gpuMb: 40 });
  }
  return run("dealBurst", rows);
}

test("dealBurst passes ten fresh mounts at the display's rate, and fails a missing deal, a stall in one, a slow rate or no system state", () => {
  const v = verdict(deals(), "dealBurst");
  assert.equal(v?.pass, true, JSON.stringify(v?.metrics));
  assert.equal(verdict(deals({ n: 9 }), "dealBurst")?.pass, false);
  assert.equal(verdict(deals({ stallIn: 3 }), "dealBurst")?.pass, false);
  assert.equal(verdict(deals({ hz: 80 }), "dealBurst")?.pass, false);
  assert.equal(verdict(deals({ noSys: true }), "dealBurst")?.pass, false);
});
