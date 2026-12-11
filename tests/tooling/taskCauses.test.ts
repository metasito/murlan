import { test } from "node:test";
import assert from "node:assert/strict";
import { causeOf, taskCauses, type RawTraceEvent } from "../e2e/helpers/taskCauses.ts";

const MAIN = { ph: "M", name: "thread_name", ts: 0, pid: 1, tid: 7, args: { name: "CrRendererMain" } };
const slice = (name: string, ts: number, ms: number, extra: Partial<RawTraceEvent> = {}): RawTraceEvent => ({
  name,
  ph: "X",
  ts: ts * 1000,
  dur: ms * 1000,
  pid: 1,
  tid: 7,
  ...extra,
});

test("a forced style recalculation inside a script call is style, and the script keeps only its own time", () => {
  const out = taskCauses([MAIN, slice("RunTask", 0, 80), slice("FunctionCall", 0, 60), slice("UpdateLayoutTree", 10, 20), slice("Paint", 60, 15)]);
  assert.equal(out.all.script, 40);
  assert.equal(out.all.style, 20);
  assert.equal(out.all.paint, 15);
  assert.equal(out.all.other, 5, "the task's own time outside its children");
  assert.deepEqual(out.long, out.all, "an 80 ms task is a long task, so all of it is long-task time");
  assert.equal(out.longTasks, 1);
});

test("a short task's time counts in all, not in long", () => {
  const out = taskCauses([MAIN, slice("RunTask", 0, 30), slice("Layerize", 0, 30), slice("RunTask", 40, 70), slice("MinorGC", 40, 70)]);
  assert.equal(out.all.composite, 30);
  assert.equal(out.long.composite, 0);
  assert.equal(out.all.gc, 70);
  assert.equal(out.long.gc, 70);
  assert.equal(out.longTasks, 1);
});

test("begin and end pairs nest like complete slices", () => {
  const out = taskCauses([
    MAIN,
    { name: "RunTask", ph: "B", ts: 0, pid: 1, tid: 7 },
    { name: "Layout", ph: "B", ts: 5_000, pid: 1, tid: 7 },
    { name: "Layout", ph: "E", ts: 65_000, pid: 1, tid: 7 },
    { name: "RunTask", ph: "E", ts: 70_000, pid: 1, tid: 7 },
  ]);
  assert.equal(out.long.layout, 60);
  assert.equal(out.long.other, 10);
});

test("only renderer main threads count", () => {
  const out = taskCauses([MAIN, slice("Paint", 0, 90, { tid: 8 }), slice("Paint", 0, 90, { pid: 2 })]);
  assert.equal(out.all.paint, 0);
});

test("paint is kept by the node that owns the painted layer", () => {
  const out = taskCauses([MAIN, slice("Paint", 0, 4, { args: { data: { nodeId: 31 } } }), slice("Paint", 10, 6, { args: { data: { nodeId: 31 } } })]);
  assert.deepEqual([...out.paintByNode], [[31, 10]]);
});

test("garbage collection is recognised by its trace names", () => {
  for (const name of ["MinorGC", "MajorGC", "V8.GCScavenger", "BlinkGC.AtomicPhase", "CppGC.AtomicMark"]) assert.equal(causeOf(name), "gc", name);
  assert.equal(causeOf("HitTest"), "other");
  assert.equal(causeOf("V8.Execute"), "script", "V8's own slices inside a script call stay script");
});
