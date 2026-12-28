#!/usr/bin/env node
// report.mjs <dir>: one table of every `realTable` record in the directory, with the CPU of the threads sampled beside it.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";

const DIR = process.argv[2];
const TICK_60 = 1000 / 60;
const TICK_120 = 1000 / 120;
const SLACK_MS = 150;

const parse = (line) => {
  try {
    return [JSON.parse(line)];
  } catch {
    return [];
  }
};
const rows = (file) => (existsSync(file) ? readFileSync(file, "utf8").split("\n").filter(Boolean).flatMap(parse) : []);
const pct = (n, of) => (of ? ((100 * n) / of).toFixed(1) : "–");
const quantile = (v, q) => (v.length ? [...v].sort((a, b) => a - b)[Math.min(v.length - 1, Math.floor(v.length * q))] : NaN);
const sum = (v) => v.reduce((s, x) => s + x, 0);
const mean = (v) => (v.length ? sum(v) / v.length : NaN);

/** Between two instants: each thread's CPU as a share of one core, merged by process and thread name; wake-ups a second; memory at the end. */
function spent(samples, from, to) {
  const threads = {};
  let memory = 0;
  let wakeups = 0;
  for (const pid of new Set(samples.map((s) => s.pid))) {
    const own = samples.filter((s) => s.pid === pid && s.wall >= from - SLACK_MS && s.wall <= to + SLACK_MS);
    if (own.length < 2) continue;
    const [a, b] = [own[0], own.at(-1)];
    const ms = b.wall - a.wall;
    memory += b.footprintMb ?? 0;
    wakeups += (1000 * ((b.wakeups ?? 0) - (a.wakeups ?? 0))) / ms;
    const first = Object.keys(b.threads)[0];
    for (const [id, [cpu]] of Object.entries(b.threads)) {
      const name = id === first ? "main" : id.split("#")[0].replace(/ThreadPool.*|.*Worker.*/, "workers");
      const key = `${b.name}/${name}`;
      threads[key] = (threads[key] ?? 0) + (100 * (cpu - (a.threads[id]?.[0] ?? 0))) / ms;
    }
  }
  return { threads, memory, wakeups };
}

function readCell(files) {
  const moments = new Map();
  for (const file of files) {
    const all = rows(path.join(DIR, file));
    const failed = all.filter((r) => (r.k === "scenario" && r.error) || r.k === "crash").map((r) => r.error ?? r.message);
    console.error(`${file}: ${JSON.stringify(all.find((r) => r.k === "screen") ?? {})} ${failed.join("; ")}`);
    const samples = rows(path.join(DIR, file.replace(/\.ndjson$/, ".threads.ndjson")));
    const ended = (start) => all.find((r) => r.k === "moment" && r.phase === "end" && r.name === start.name && r.round === start.round && r.t >= start.t);
    const starts = all.filter((r) => r.k === "moment" && r.phase === "start" && ended(r));
    // A sampler that died leaves every moment after it reading as idle.
    const sampled = Math.max(...samples.map((s) => s.wall));
    const cut = samples.length > 0 && starts.some((start) => sampled < ended(start).wall - SLACK_MS);
    for (const start of starts) {
      const end = ended(start);
      const m = moments.get(start.name) ?? { dts: [], lags: [], spent: [], cut: 0 };
      const inside = (r) => r.t > start.t && r.t <= end.t + TICK_60;
      m.dts.push(...all.filter((r) => r.k === "frame" && r.dt && inside(r)).map((r) => r.dt));
      m.lags.push(...all.filter((r) => r.k === "jsLag" && inside(r)).map((r) => r.dt));
      if (cut) m.cut++;
      else if (samples.length) m.spent.push(spent(samples, start.wall, end.wall));
      moments.set(start.name, m);
    }
  }
  return moments;
}

console.log("cell | moment | frames | median ms | late at 60, % (lost) | hitch ms/s | over 8.3 ms, % | longest ms | JS stalls, longest ms | CPU, % of a core | wake-ups/s | MB | busiest threads\n--- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | ---");
const cells = {};
for (const f of readdirSync(DIR).filter((f) => f.endsWith(".ndjson") && !f.endsWith(".threads.ndjson")).sort()) (cells[f.replace(/(\.\d+)?\.ndjson$/, "")] ??= []).push(f);
for (const [cell, files] of Object.entries(cells)) {
  for (const [name, { dts, lags, spent: runs, cut }] of readCell(files)) {
    const threads = {};
    for (const run of runs) for (const [k, v] of Object.entries(run.threads)) threads[k] = (threads[k] ?? 0) + v / runs.length;
    const busy = Object.entries(threads).sort((a, b) => b[1] - a[1]);
    console.log(
      [
        cell, name, dts.length, quantile(dts, 0.5).toFixed(1),
        `${pct(dts.filter((d) => d > TICK_60 * 1.5).length, dts.length)} (${sum(dts.map((dt) => Math.max(0, Math.round(dt / TICK_60) - 1)))})`,
        dts.length ? ((1000 * sum(dts.filter((d) => d > TICK_60 * 1.5).map((d) => d - TICK_60))) / sum(dts)).toFixed(1) : "–",
        pct(dts.filter((d) => d > TICK_120 * 1.1).length, dts.length),
        Math.max(0, ...dts).toFixed(0),
        `${lags.length}, ${Math.max(0, ...lags).toFixed(0)}`,
        ...(runs.length ? [sum(busy.map(([, v]) => v)), mean(runs.map((r) => r.wakeups)), mean(runs.map((r) => r.memory))].map((v) => v.toFixed(0)) : ["–", "–", "–"]),
        busy.slice(0, 8).map(([k, v]) => `${k} ${v.toFixed(0)}`).join(", ") + (cut ? ` (left out, sampler stopped early: ${cut})` : ""),
      ].join(" | ")
    );
  }
}
for (const f of readdirSync(DIR).filter((f) => f.endsWith(".trace-summary.json")).sort()) {
  console.log(`\nTRACE ${f}`);
  for (const m of JSON.parse(readFileSync(path.join(DIR, f), "utf8"))) {
    const threads = Object.entries(m.threads).map(([k, t]) => `${k} ${t.ms} ms, p50 ${t.p50} p95 ${t.p95}, >8.3 ${t["over8.3%"]} %, >16.7 ${t["over16.7%"]} %, max ${t.longest}`);
    console.log(`${m.name}: ${m.ms} ms, ${m.frames} frames, gpu ${m.gpuDeviceMs} | ${threads.join(" ; ")} | ${JSON.stringify(m.counts)} | ${m.longFrames.join(" ")}`);
  }
}
