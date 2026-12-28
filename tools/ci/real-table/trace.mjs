// What each moment of a Chrome trace cost: work a thread, a frame, and how often each kind of drawing ran.
const COUNTED = ["Layout", "UpdateLayoutTree", "PrePaint", "Paint", "RasterTask", "ImageDecodeTask", "ImageUploadTask", "ImageRasterTask", "GpuImageDecodeCache::UploadImage", "Decode Image", "Decode LazyPixelRef", "Layerize", "Commit", "MinorGC", "MajorGC"];
const LONG_MS = 25;

const share = (values, limit) => (values.length ? +((100 * values.filter((v) => v > limit).length) / values.length).toFixed(1) : null);
const at = (values, q) => (values.length ? +[...values].sort((a, b) => a - b)[Math.min(values.length - 1, Math.floor(values.length * q))].toFixed(1) : null);

export function readTrace({ traceEvents: events }) {
  const thread = new Map();
  for (const e of events) if (e.name === "thread_name") thread.set(`${e.pid}:${e.tid}`, e.args.name);
  const on = (e) => (thread.get(`${e.pid}:${e.tid}`) ?? "?").replace(/(Worker|Pool\w*).*/, "$1");
  const marks = events.filter((e) => /^moment (start|end) /.test(e.name)).sort((a, b) => a.ts - b.ts);
  const page = marks[0]?.pid;
  const tasks = events.filter((e) => e.ph === "X" && /^(ThreadControllerImpl::RunTask|ThreadPool_RunTask|RunTask)$/.test(e.name) && (thread.get(`${e.pid}:${e.tid}`) !== "CrRendererMain" || e.pid === page));
  const outer = [];
  const until = new Map();
  for (const e of tasks.sort((a, b) => a.ts - b.ts || b.dur - a.dur)) {
    const key = `${e.pid}:${e.tid}`;
    if (e.ts < (until.get(key) ?? 0)) continue;
    until.set(key, e.ts + e.dur);
    outer.push(e);
  }
  const began = events.some((e) => e.name === "BeginMainThreadFrame" && e.pid === page) ? "BeginMainThreadFrame" : "Commit";
  const frames = events.filter((e) => e.name === began && e.pid === page && e.ph !== "E").map((e) => e.ts).sort((a, b) => a - b);
  const device = events.filter((e) => /gpu\.device/.test(e.cat ?? "") && e.dur);
  const gpuWork = events.filter((e) => e.ph === "X" && thread.get(`${e.pid}:${e.tid}`) === "CrGpuMain").sort((a, b) => a.ts - b.ts || b.dur - a.dur);
  const gpuMain = (from, to) => {
    const spent = {};
    const open = [];
    const close = (e) => {
      const from = e.args?.src_func ?? e.args?.task?.src_func;
      const s = (spent[from ? `${e.name} ${from}` : e.name] ??= { ms: 0, n: 0 });
      s.ms += (e.dur - e.inner) / 1000;
      s.n++;
    };
    for (const e of gpuWork.filter((e) => e.ts >= from && e.ts < to)) {
      while (open.length && open.at(-1).ts + open.at(-1).dur <= e.ts) close(open.pop());
      if (open.length) open.at(-1).inner += e.dur;
      open.push({ ...e, inner: 0 });
    }
    open.forEach(close);
    return Object.entries(spent).sort((a, b) => b[1].ms - a[1].ms).slice(0, 14).map(([k, s]) => `${k}: ${s.ms.toFixed(0)} ms in ${s.n}`);
  };
  return marks.filter((m) => m.name.startsWith("moment start")).map((m) => {
    const name = m.name.slice("moment start ".length);
    const end = marks.find((x) => x.ts > m.ts && x.name === `moment end ${name}`)?.ts ?? m.ts;
    const inside = (e) => e.ts >= m.ts && e.ts < end;
    const starts = frames.filter((t) => t >= m.ts && t < end);
    const byThread = {};
    for (const e of outer.filter(inside)) {
      const t = (byThread[on(e)] ??= { ms: 0, longest: 0, frames: starts.map(() => 0) });
      const ms = e.dur / 1000;
      t.ms += ms;
      t.longest = Math.max(t.longest, ms);
      const i = starts.findLastIndex((s) => s <= e.ts);
      if (i >= 0) t.frames[i] += ms;
    }
    const counts = Object.fromEntries(COUNTED.map((n) => [n, events.filter((e) => e.name === n && e.ph !== "E" && inside(e)).length]).filter(([, n]) => n));
    const main = byThread.CrRendererMain?.frames ?? [];
    return {
      name,
      ms: Math.round((end - m.ts) / 1000),
      frames: starts.length,
      threads: Object.fromEntries(Object.entries(byThread).filter(([, t]) => t.ms > 5).sort((a, b) => b[1].ms - a[1].ms).slice(0, 10).map(([k, t]) => [k, { ms: Math.round(t.ms), longest: Math.round(t.longest), p50: at(t.frames, 0.5), p95: at(t.frames, 0.95), "over8.3%": share(t.frames, 8.33), "over16.7%": share(t.frames, 16.7) }])),
      gpuDeviceMs: device.length ? Math.round(device.filter(inside).reduce((s, e) => s + e.dur / 1000, 0)) : null,
      counts,
      gpuMain: gpuMain(m.ts, end),
      longFrames: main.flatMap((ms, i) => (ms > LONG_MS ? [`${Math.round(ms)}ms@${Math.round((starts[i] - m.ts) / 1000)}`] : [])).slice(0, 12),
    };
  });
}
