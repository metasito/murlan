import type { DiagRow } from "./types";

const AFTER_MS = 1000;
const LATE_MS = 25;
const FRAME_MS = 1000 / 60;
const THERMAL = ["cool", "warm", "hot", "very hot"];

export const NOT_TOLD = "not available";

type Row<K extends DiagRow["k"]> = Extract<DiagRow, { k: K }>;
type Span = { from: number; to: number };

export const rowsOf = <K extends DiagRow["k"]>(rows: readonly DiagRow[], k: K): Row<K>[] => rows.filter((r): r is Row<K> => r.k === k);

/** The second after each landing among `rows`: late is late for 60 a second, on any screen. */
export function landingFigures(rows: readonly DiagRow[]) {
  const frames = rowsOf(rows, "frame").filter((r) => Number.isFinite(r.dt));
  const landings = rowsOf(rows, "trigger").flatMap((r) => (r.name === "flightContact" ? [r.t] : []));
  const after = landings.map((at) => frames.filter((f) => f.t > at && f.t <= at + AFTER_MS).map((f) => f.dt));
  const all = after.flat();
  if (all.length === 0) return null;
  const late = all.filter((dt) => dt > LATE_MS);
  return {
    latePct: (100 * late.length) / all.length,
    longestMs: Math.max(...all),
    waitedMs: late.reduce((sum, dt) => sum + dt - FRAME_MS, 0) / landings.length,
    fps: (1000 * all.length) / all.reduce((sum, dt) => sum + dt, 0),
  };
}

/** How much a counter that only ever rises rose a second inside the spans, read between its two nearest samples; null where it is missing or never moves at all, which is a phone that does not tell. */
export function perSecond(samples: readonly { t: number; v: number | undefined }[], spans: readonly Span[]): number | null {
  const known = samples.filter((s): s is { t: number; v: number } => typeof s.v === "number" && Number.isFinite(s.v) && s.v >= 0);
  if (known.length < 2 || known.every((s) => s.v === known[0].v)) return null;
  const at = (t: number) => {
    const next = known.findIndex((s) => s.t >= t);
    if (next <= 0) return next === 0 ? known[0].v : known[known.length - 1].v;
    const [a, b] = [known[next - 1], known[next]];
    return a.v + ((b.v - a.v) * (t - a.t)) / (b.t - a.t);
  };
  const seconds = spans.reduce((sum, { from, to }) => sum + to - from, 0) / 1000;
  return seconds > 0 ? spans.reduce((sum, { from, to }) => sum + at(to) - at(from), 0) / seconds : null;
}

const inside = (spans: readonly Span[], t: number) => spans.some(({ from, to }) => t >= from && t <= to);

/** Each picture `row` tells of as its own time: a row holds a second of them, counted from its first. */
const spread = (row: { t: number; at: readonly number[] }) => row.at.map((at) => row.t + at);

/** Gaps between the drawables of the narrowest canvas, `ScreenPace`'s dot, as the screen showed them. */
export function shownGaps(rows: readonly DiagRow[], spans: readonly Span[]): number[] {
  const shown = rowsOf(rows, "drawablesShown").flatMap((row) => row.at.flatMap((at, i) => (at === 0 ? [] : [{ t: row.t + at, wide: row.wide[i] }])));
  const dot = Math.min(...shown.map((s) => s.wide));
  return spans.flatMap((span) => {
    const times = shown.filter((s) => s.wide === dot && inside([span], s.t)).map((s) => s.t).sort((a, b) => a - b);
    return times.slice(1).map((t, i) => t - times[i]);
  });
}

export const latePct = (gaps: readonly number[]): number | null => (gaps.length === 0 ? null : (100 * gaps.filter((g) => g > LATE_MS).length) / gaps.length);

/** Everything a stretch of the run says about itself; null is a value the phone did not give. */
export function stretchFigures(rows: readonly DiagRow[], spans: readonly Span[]): Record<string, number | null> {
  const seconds = spans.reduce((sum, { from, to }) => sum + to - from, 0) / 1000;
  const meters = rowsOf(rows, "meter");
  const inMeters = meters.filter((m) => inside(spans, m.t));
  const rise = (of: (m: Row<"meter">) => number | undefined) => perSecond(meters.map((m) => ({ t: m.t, v: of(m) })), spans);
  const most = (of: (m: Row<"meter">) => number | undefined) => {
    const values = inMeters.flatMap((m) => of(m) ?? []);
    return values.length ? Math.max(...values) : null;
  };
  const frames = rowsOf(rows, "frame").filter((f) => inside(spans, f.t) && Number.isFinite(f.dt));
  let [hitch, refreshes, stalled] = [0, 0, 0];
  for (const row of rowsOf(rows, "refreshes")) {
    spread(row).forEach((t, i, times) => {
      if (!inside(spans, t)) return;
      refreshes++;
      stalled = Math.max(stalled, row.late[i]);
      if (i > 0) hitch += Math.max(0, t - times[i - 1] - row.budget[i - 1]);
    });
  }
  const waits = rowsOf(rows, "drawableWaits").flatMap((row) => spread(row).flatMap((t, i) => (inside(spans, t) ? [row.ms[i]] : [])));
  const cpu = perSecond(rowsOf(rows, "sys").map((s) => ({ t: s.t, v: s.cpuMs })), spans);
  const heap = rowsOf(rows, "jsHeap").filter((h) => inside(spans, h.t)).map((h) => h.mb);
  return {
    seconds,
    latePct: latePct(frames.map((f) => f.dt)),
    longestMs: frames.length ? Math.max(...frames.map((f) => f.dt)) : null,
    hitchMsPerS: refreshes ? hitch / seconds : null,
    mainBusyMs: refreshes ? stalled : null,
    drawableWaitMsPerS: waits.length ? waits.reduce((a, b) => a + b, 0) / seconds : null,
    drawableWaitMostMs: waits.length ? Math.max(...waits) : null,
    cpuPct: cpu === null ? null : cpu / 10,
    gpuMsPerS: rise((m) => m.gpuMs),
    energyMw: rise((m) => m.energyMj),
    taskEnergyMw: rise((m) => m.taskEnergyMj),
    wakeupsPerS: rise((m) => m.wakeups),
    footprintMb: most((m) => m.footprintMb),
    graphicsMb: most((m) => m.graphicsMb),
    jsHeapMb: heap.length ? Math.max(...heap) : null,
    jsStallMs: Math.max(0, ...rowsOf(rows, "jsLag").filter((r) => inside(spans, r.t)).map((r) => r.dt)),
  };
}

/** CPU of each named thread over the spans, in % of one core, busiest first. */
export function threadFigures(rows: readonly DiagRow[], spans: readonly Span[]): Record<string, number> {
  const byThread = new Map<string, { t: number; v: number }[]>();
  // A row carries only the threads that ran since the one before it.
  for (const row of rowsOf(rows, "threads")) {
    for (const [id, v] of Object.entries(row.ms)) byThread.set(id, [...(byThread.get(id) ?? []), { t: row.t, v }]);
  }
  const byName: Record<string, number> = {};
  for (const [id, samples] of byThread) {
    const name = id.slice(id.indexOf(" ") + 1);
    byName[name] = (byName[name] ?? 0) + (perSecond(samples, spans) ?? 0) / 10;
  }
  return Object.fromEntries(Object.entries(byName).filter(([, pct]) => pct >= 0.1).sort((a, b) => b[1] - a[1]));
}

export function heatLine(sys: readonly Row<"sys">[]): string {
  const [first, last] = [sys[0], sys[sys.length - 1]];
  if (!first) return `Heat, power and battery ${NOT_TOLD}.`;
  const heat = (s: Row<"sys">) => THERMAL[s.thermal] ?? String(s.thermal);
  const battery = (s: Row<"sys">) => (s.battery < 0 ? "?" : `${Math.round(s.battery * 100)} %`);
  const low = sys.some((s) => s.lowPower) ? "ON" : "off";
  return `Heat ${heat(first)} to ${heat(last)}. Battery ${battery(first)} to ${battery(last)}${sys.some((s) => s.charging) ? ", charging" : ""}. Low Power Mode ${low}. Up to ${last.maxFps} a second.`;
}
