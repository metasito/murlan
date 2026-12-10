// The turn chip's lag behind the server's deadline, as a client sees it (#2188).
import { test } from "node:test";
import assert from "node:assert/strict";
import { chipLateMs, turnLag, windowAfter } from "../../lib/diagnostics/turnLag.ts";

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

test("an auto-pass reads the window of the player it names, though the next turn's deadline came first", () => {
  turnLag.forgetTable();
  const table = (turn: number) => ({ players: [{ name: "Ana" }, { name: "Ben" }], currentTurnIndex: turn });
  turnLag.deadline(table(0), { turnDeadlineMs: 10_000, turnSecondsRemaining: 3 }, 1_000);
  turnLag.deadline(table(1), { turnDeadlineMs: 13_000, turnSecondsRemaining: 30 }, 3_500);
  assert.equal(turnLag.autoPassed("Ana", 3_600), 400);
  assert.equal(turnLag.autoPassed("Dee", 3_600), null, "a player with no window was read as one");
  turnLag.forgetTable();
  assert.equal(turnLag.autoPassed("Ana", 3_600), null, "a table's windows outlived it");
});

test("how late the chip runs is what it still shows when the server's move lands", () => {
  const w = windowAfter(undefined, { turnDeadlineMs: 90_000, turnSecondsRemaining: 3 }, 1_000);
  assert.equal(chipLateMs(w, 3_400), 600);
  assert.equal(chipLateMs(w, 4_200), -200);
});
