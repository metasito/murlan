#!/usr/bin/env node
/**
 * One bench run in, one perf manifest out: the bridge between the device bench
 * (`lib/diagnostics/`, rows posted to the collector) and the manifest a PR body
 * may quote (`scripts/bench/perf-manifest.mjs`, docs/engineering/perf/README.md). Before this, a
 * run on a device-matrix row produced gate verdicts and raw rows, and turning
 * its frame times into manifest evidence was hand work nobody did — so the
 * `android-mid` and `iphone-60` rows had no evidence at all.
 *
 *   node scripts/bench/perf-from-bench.mjs diagnostics/<run>.ndjson \
 *     --row android-mid --rig "Pixel 8, Android 15" \
 *     --base <baseSha> --head <headSha> > manifest.json
 *
 * The manifest JSON goes to stdout; a per-scenario summary (n, p50/p95/p99,
 * dropped frames) goes to stderr. It refuses, naming the reason, rather than
 * mint evidence from a run with lost or dropped batches, a dev build labelled
 * release, a scenario that never ran, or a refresh rate it would have to guess
 * for the dropped-frame count. Frame intervals are the UI thread's own
 * (`FrameProbe`, Reanimated's frame callback), recorded only while a scenario
 * window is open; with diagnostics off the probe is not in the bundle at all.
 */
import fs from "node:fs";
import { isInvokedDirectly } from "../lib/entry.mjs";
import { createManifest, percentile } from "./perf-manifest.mjs";

/** The rows of docs/engineering/perf/DEVICE-MATRIX.md, with the refresh each row's name fixes. */
export const DEVICE_ROWS = Object.freeze({
  "iphone-120": 120,
  "iphone-60": 60,
  "android-mid": 60,
  "web-throttled": null,
  "web-mobile": null,
});

/** Scenarios whose frame windows are the matrix rows' evidence. */
export const DEFAULT_SCENARIOS = Object.freeze(["sustained", "dealBurst", "throwStalls"]);

/**
 * One scenario's frame summary. A dropped frame is a missed refresh: an
 * interval spanning k refresh periods dropped k − 1, counted only once it
 * passes one and a half periods so jitter around one period drops nothing.
 */
export function frameSummary(dts, hz) {
  const samples = dts.filter((dt) => Number.isFinite(dt) && dt > 0);
  if (samples.length === 0) throw new Error("frameSummary: no frame samples");
  if (!(hz > 0)) throw new Error("frameSummary: refresh rate unknown, dropped frames would be a guess");
  const period = 1000 / hz;
  let dropped = 0;
  for (const dt of samples) {
    if (dt >= period * 1.5) dropped += Math.round(dt / period) - 1;
  }
  return {
    frames: samples.length,
    hz,
    p50: percentile(samples, 50),
    p95: percentile(samples, 95),
    p99: percentile(samples, 99),
    worst: Math.max(...samples),
    droppedFrames: dropped,
    meanHz: (samples.length * 1000) / samples.reduce((a, b) => a + b, 0),
  };
}

// The collector file holds batches in arrival order; the phone numbered them
// in send order, and a batch whose answer was lost lands twice. Same reading
// as scripts/bench/diagnostics-verdict.mjs, which judges the gates from these rows.
function inSendOrder(rows) {
  if (!rows.some((r) => Number.isFinite(r.seq))) return rows;
  const seen = new Set();
  let copy = false;
  const once = rows.filter((r) => {
    if (r.k === "batch") copy = seen.has(r.seq) || (seen.add(r.seq), false);
    return !copy;
  });
  return once
    .map((r, i) => [r, i])
    .sort(([a, i], [b, j]) => (a.session === b.session ? (a.seq ?? 0) - (b.seq ?? 0) : 0) || i - j)
    .map(([r]) => r);
}

function bracket(all, scenario) {
  const start0 = all.findLastIndex((r) => r.k === "scenario" && r.name === scenario && r.phase === "start");
  if (start0 === -1) return null;
  const session = all[start0].session;
  const rows = inSendOrder(all.filter((r) => r.session === session));
  const start = rows.findLastIndex((r) => r.k === "scenario" && r.name === scenario && r.phase === "start");
  const end = rows.findIndex((r, i) => i > start && r.k === "scenario" && r.name === scenario && r.phase === "end");
  if (end === -1) return null;
  const first = rows[start].seq;
  const last = rows[end].seq;
  const numbered = Number.isFinite(first) && Number.isFinite(last);
  const batches = rows.filter((r) => r.k === "batch" && (!numbered || (r.seq >= first && r.seq <= last)));
  const seen = new Set(batches.map((r) => r.seq));
  const lost = numbered ? Array.from({ length: last - first + 1 }, (_, i) => first + i).filter((q) => !seen.has(q)) : [];
  const dropped = batches.reduce((n, r) => n + (r.dropped ?? 0), 0);
  return { rows: rows.slice(start, end + 1), session, error: rows[end].error ?? null, lost, dropped };
}

function refreshHz(rows, row, given) {
  if (given) return given;
  const reported = rows.filter((r) => r.k === "sys" && r.maxFps > 0).map((r) => r.maxFps);
  if (reported.length > 0) return Math.max(...reported);
  return DEVICE_ROWS[row] ?? null;
}

/**
 * The manifest for one bench run. `options`: row, rigLabel, baseSha, headSha,
 * and optionally rigKind (default "device"), buildType (default "release"),
 * hz, scenarios, throttle (default unthrottled, said out loud).
 */
export function manifestFromBench(rows, options) {
  const {
    row,
    rigLabel,
    baseSha,
    headSha,
    rigKind = "device",
    buildType = "release",
    hz: givenHz = null,
    scenarios = DEFAULT_SCENARIOS,
    throttle = { cpu: 1, network: "unthrottled" },
  } = options;
  if (!(row in DEVICE_ROWS)) {
    throw new Error(`row: "${row}" is not a device-matrix row (${Object.keys(DEVICE_ROWS).join(", ")})`);
  }
  const rawSamples = {};
  const frameSummaryByScenario = {};
  for (const scenario of scenarios) {
    const part = bracket(rows, scenario);
    if (!part) throw new Error(`${scenario}: no completed run in this file, so it is not evidence`);
    if (part.error) throw new Error(`${scenario}: the run ended in error (${part.error})`);
    if (part.lost.length > 0) throw new Error(`${scenario}: batches ${part.lost.join(", ")} never arrived`);
    if (part.dropped > 0) throw new Error(`${scenario}: the recorder dropped ${part.dropped} rows`);
    const build = rows.findLast((r) => r.k === "build" && r.session === part.session);
    if (!build) throw new Error(`${scenario}: no build row, so the build type cannot be checked`);
    if (buildType === "release" && (build.dev || !build.scriptURL || /^https?:/i.test(build.scriptURL))) {
      throw new Error(`${scenario}: not an embedded Release bundle, so it cannot be labelled release`);
    }
    const dts = part.rows.filter((r) => r.k === "frame" && r.dt > 0).map((r) => r.dt);
    if (dts.length === 0) throw new Error(`${scenario}: no frame samples recorded`);
    const hz = refreshHz(part.rows, row, givenHz);
    frameSummaryByScenario[scenario] = frameSummary(dts, hz);
    rawSamples[`frameMs:${scenario}`] = dts;
  }
  return createManifest({
    baseSha,
    headSha,
    rig: { kind: rigKind, label: rigLabel },
    throttle,
    buildType,
    row,
    frameSummary: frameSummaryByScenario,
    rawSamples,
  });
}

export function summaryLines(manifest) {
  return Object.entries(manifest.frameSummary).map(
    ([scenario, s]) =>
      `${scenario}: ${s.frames} frames at ${s.hz} Hz, p50 ${s.p50.toFixed(2)} ms, ` +
      `p95 ${s.p95.toFixed(2)} ms, p99 ${s.p99.toFixed(2)} ms, worst ${s.worst.toFixed(2)} ms, ` +
      `${s.droppedFrames} dropped, mean ${s.meanHz.toFixed(1)} Hz`,
  );
}

function parseArgs(argv) {
  const [file, ...rest] = argv;
  const options = {};
  for (let i = 0; i < rest.length; i += 2) {
    const flag = rest[i];
    const value = rest[i + 1];
    if (!flag?.startsWith("--") || value === undefined) {
      throw new Error(
        "usage: perf-from-bench.mjs <run.ndjson> --row <row> --rig <label> --base <sha> --head <sha> " +
          "[--hz n] [--scenarios a,b] [--kind device|simulator|browser] [--build release|profile|debug]",
      );
    }
    options[flag.slice(2)] = value;
  }
  return { file, options };
}

if (isInvokedDirectly(process.argv[1], import.meta.url)) {
  try {
    const { file, options } = parseArgs(process.argv.slice(2));
    if (!file) throw new Error("usage: perf-from-bench.mjs <run.ndjson> --row <row> --rig <label> --base <sha> --head <sha>");
    const rows = fs.readFileSync(file, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));
    const manifest = manifestFromBench(rows, {
      row: options.row,
      rigLabel: options.rig,
      baseSha: options.base,
      headSha: options.head,
      rigKind: options.kind,
      buildType: options.build,
      hz: options.hz ? Number(options.hz) : null,
      scenarios: options.scenarios ? options.scenarios.split(",") : undefined,
    });
    for (const line of summaryLines(manifest)) console.error(line);
    console.log(JSON.stringify(manifest, null, 2));
  } catch (error) {
    console.error(error.message);
    process.exit(1);
  }
}
