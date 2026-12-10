// The turn chip's lag behind the server's deadline, as a client sees it (#2188).
import { test } from "node:test";
import assert from "node:assert/strict";
import { chipLateMs, windowAfter } from "../../lib/diagnostics/turnLag.ts";

test("a deadline starts the chip's window at its arrival, whole seconds long", () => {
  const w = windowAfter(undefined, { turnDeadlineMs: 90_000, turnSecondsRemaining: 30 }, 1_000);
  assert.equal(w.endsAt, 31_000);
});

test("the same deadline sent again leaves the running window alone, as the chip does", () => {
  const first = windowAfter(undefined, { turnDeadlineMs: 90_000, turnSecondsRemaining: 30 }, 1_000);
  assert.equal(windowAfter(first, { turnDeadlineMs: 90_000, turnSecondsRemaining: 30 }, 5_000), first);
});

test("a new deadline, or the same one with other seconds, restarts the window", () => {
  const first = windowAfter(undefined, { turnDeadlineMs: 90_000, turnSecondsRemaining: 30 }, 1_000);
  assert.equal(windowAfter(first, { turnDeadlineMs: 95_000, turnSecondsRemaining: 30 }, 5_000).endsAt, 35_000);
  assert.equal(windowAfter(first, { turnDeadlineMs: 90_000, turnSecondsRemaining: 26 }, 5_000).endsAt, 31_000);
});

test("how late the chip runs is what it still shows when the server's move lands", () => {
  const w = windowAfter(undefined, { turnDeadlineMs: 90_000, turnSecondsRemaining: 3 }, 1_000);
  assert.equal(chipLateMs(w, 3_400), 600);
  assert.equal(chipLateMs(w, 4_200), -200);
});
