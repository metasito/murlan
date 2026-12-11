// Main-thread time from a Chrome trace, split by what spent it: the part `Performance.getMetrics`
// leaves as one remainder (paint, layerization and compositing, garbage collection).

export type Cause = "script" | "style" | "layout" | "paint" | "composite" | "gc" | "other";

export const CAUSES: readonly Cause[] = ["script", "style", "layout", "paint", "composite", "gc", "other"];

/** Chrome's own trace event names, grouped the way the DevTools Performance panel colours them. */
const BY_NAME: Record<string, Cause> = {
  FunctionCall: "script",
  EvaluateScript: "script",
  TimerFire: "script",
  FireAnimationFrame: "script",
  FireIdleCallback: "script",
  EventDispatch: "script",
  RunMicrotasks: "script",
  "v8.compile": "script",
  "v8.compileModule": "script",
  "v8.evaluateModule": "script",
  "v8.produceCache": "script",
  XHRReadyStateChange: "script",
  XHRLoad: "script",
  UpdateLayoutTree: "style",
  RecalculateStyles: "style",
  ParseAuthorStyleSheet: "style",
  Layout: "layout",
  PrePaint: "paint",
  Paint: "paint",
  PaintImage: "paint",
  "Decode Image": "paint",
  Layerize: "composite",
  UpdateLayer: "composite",
  UpdateLayerTree: "composite",
  CompositeLayers: "composite",
  Commit: "composite",
};

export function causeOf(name: string): Cause {
  if (BY_NAME[name]) return BY_NAME[name];
  if (/^(Minor|Major)GC$|^(V8|Blink|Cpp)\.?GC|GC_/.test(name)) return "gc";
  return /^v8\./i.test(name) ? "script" : "other";
}

export interface RawTraceEvent {
  name: string;
  ph: string;
  ts: number;
  dur?: number;
  pid: number;
  tid: number;
  args?: { name?: string; data?: { nodeId?: number } };
}

/** A main-thread task this long is a long task, as `PerformanceObserver` reports one. */
export const LONG_TASK_MS = 50;

export interface TaskCauses {
  /** Milliseconds by cause: in every task, and in long tasks alone. */
  all: Record<Cause, number>;
  long: Record<Cause, number>;
  longTasks: number;
  /** Paint milliseconds by the backend node id each `Paint` names: the element that owns the painted layer. */
  paintByNode: Map<number, number>;
}

const zero = (): Record<Cause, number> => Object.fromEntries(CAUSES.map((c) => [c, 0])) as Record<Cause, number>;

/**
 * Self time on every renderer main thread, so a style recalculation forced inside a script call counts as
 * style and the script keeps only its own time. A slice the trace opened and never closed is dropped.
 */
export function taskCauses(events: readonly RawTraceEvent[]): TaskCauses {
  const main = new Set(
    events.filter((e) => e.ph === "M" && e.name === "thread_name" && e.args?.name === "CrRendererMain").map((e) => `${e.pid}:${e.tid}`)
  );
  const threads = new Map<string, { name: string; ts: number; dur: number; node?: number }[]>();
  const open = new Map<string, RawTraceEvent[]>();
  for (const e of events) {
    const thread = `${e.pid}:${e.tid}`;
    if (!main.has(thread)) continue;
    const slices = threads.get(thread) ?? threads.set(thread, []).get(thread)!;
    if (e.ph === "X" && e.dur !== undefined) slices.push({ name: e.name, ts: e.ts, dur: e.dur, node: e.args?.data?.nodeId });
    else if (e.ph === "B") (open.get(thread) ?? open.set(thread, []).get(thread)!).push(e);
    else if (e.ph === "E") {
      const begun = open.get(thread)?.pop();
      if (begun) slices.push({ name: begun.name, ts: begun.ts, dur: e.ts - begun.ts, node: begun.args?.data?.nodeId });
    }
  }

  const out: TaskCauses = { all: zero(), long: zero(), longTasks: 0, paintByNode: new Map() };
  for (const slices of threads.values()) {
    // A parent starts no later than its children and, at the same start, lasts longer.
    slices.sort((a, b) => a.ts - b.ts || b.dur - a.dur);
    const stack: { end: number; self: number; slice: (typeof slices)[number]; root: { long: boolean } }[] = [];
    const settled: typeof stack = [];
    for (const slice of slices) {
      while (stack.length && stack.at(-1)!.end <= slice.ts) settled.push(stack.pop()!);
      const parent = stack.at(-1);
      const end = slice.ts + slice.dur;
      if (parent) parent.self -= Math.min(end, parent.end) - slice.ts;
      const root = parent?.root ?? { long: slice.dur / 1000 >= LONG_TASK_MS };
      if (!parent && root.long) out.longTasks += 1;
      stack.push({ end, self: slice.dur, slice, root });
    }
    settled.push(...stack);
    for (const { self, slice, root } of settled) {
      const ms = Math.max(0, self) / 1000;
      const cause = causeOf(slice.name);
      out.all[cause] += ms;
      if (root.long) out.long[cause] += ms;
      if (slice.name === "Paint" && slice.node !== undefined) out.paintByNode.set(slice.node, (out.paintByNode.get(slice.node) ?? 0) + ms);
    }
  }
  return out;
}
