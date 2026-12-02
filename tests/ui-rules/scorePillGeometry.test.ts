import { test } from "node:test";
import assert from "node:assert/strict";
import { scorePillBox, scorePillFades, scorePillHeader, scorePillHitBox, scorePillLift, scorePillOpen, scorePillRow } from "../../components/table/scorePillModel.ts";

// The Lantern Table's own frame: `RIGHT = 846.2`, `y = 13.4`, `BOARD = {x:237, y:72}` at 874 × 402.
// No seat stands under it, so the open panel keeps the mockup's right edge.
const MOCKUP = { right: 846.2, top: 13.4, restH: 23.7, centreX: 457, unit: 1, rows: 4, seat: { top: Infinity, left: Infinity }, clearOf: -Infinity };

const close = <T extends object>(actual: T, expected: Partial<Record<keyof T, number>>) => {
  for (const [k, v] of Object.entries(expected) as [keyof T, number][]) {
    const got = actual[k] as number;
    assert.ok(Math.abs(got - v) < 1e-6, `${String(k)}: ${got} against ${v}`);
  }
};

test("the box follows renderScore's lerps between the pill, the panel and the board", () => {
  close(scorePillBox(0, 0, MOCKUP), { x: 722.2, y: 13.4, w: 124, h: 23.7, radius: 11.85 });
  close(scorePillBox(0.5, 0, MOCKUP), { x: 666.2, y: 13.4, w: 180, h: 75.85, radius: 11.925 });
  close(scorePillBox(1, 0, MOCKUP), { x: 610.2, y: 13.4, w: 236, h: 128, radius: 12 });
  close(scorePillBox(1.1, 0, MOCKUP), { w: 247.2, radius: 12 });
  close(scorePillBox(1, 0.5, MOCKUP), { x: 423.6, y: 42.7, w: 338, h: 190, radius: 14 });
  close(scorePillBox(1, 1, MOCKUP), { x: 237, y: 72, w: 440, h: 252, radius: 16 });
});

test("the press target is 44 pt tall around the pill at rest, and the panel itself when open", () => {
  close(scorePillHitBox(0, 0, MOCKUP, 44), { x: 722.2, y: 3.25, w: 124, h: 44 });
  close(scorePillHitBox(1, 0, MOCKUP, 44), { x: 610.2, y: 3.25, w: 236, h: 138.15 });
});

test("the chip fades out in the first third of the open, the panel in from .3 to .8", () => {
  close(scorePillFades(0.2, 0), { chip: 0.4, panel: 0 });
  close(scorePillFades(0.55, 0), { chip: 0, panel: 0.5 });
  close(scorePillFades(0, 0.1), { chip: 0, panel: 1 });
});

test("a row stands at its place, and moves and grows toward the board", () => {
  close(scorePillRow(2, 0, 1), { x: 8, y: 74, scale: 1 });
  close(scorePillRow(2, 1, 1), { x: 162, y: 122, scale: 1.2 });
  close(scorePillRow(1, 0, 2), { x: 16, y: 100, scale: 1 });
  close(scorePillHeader(0, 1), { x: 12, y: 8 });
  close(scorePillHeader(1, 1), { x: 164, y: 18 });
});

test("the shadow lifts with whichever of open and board is further along", () => {
  assert.equal(scorePillLift(0, 0), 0);
  assert.equal(scorePillLift(0.5, 1), 1);
  assert.equal(scorePillLift(1.1, 0), 1);
});

test("the open panel is as tall as its rows: two teams take half the standings of four seats", () => {
  close(scorePillBox(1, 0, MOCKUP), { h: 128 });
  close(scorePillBox(1, 0, { ...MOCKUP, rows: 2 }), { h: 80 });
  close(scorePillBox(1, 0, { ...MOCKUP, rows: 3 }), { h: 104 });
});

test("an open panel reaching down to the right seat opens inboard of it, and one clear of it keeps its edge", () => {
  const seated = { ...MOCKUP, seat: { top: 100, left: 700 }, clearOf: 454 };
  close(scorePillBox(1, 0, seated), { x: 454, w: 236 });
  close(scorePillBox(0, 0, seated), { x: 722.2, w: 124 });
  close(scorePillBox(0.5, 0, seated), { x: 588.1, w: 180 });
  close(scorePillBox(1, 0, { ...seated, rows: 2 }), { x: 610.2, h: 80 });
});

test("with no room inboard of the right seat, the panel shrinks until it ends above it", () => {
  const boxed = { ...MOCKUP, seat: { top: 100, left: 700 }, clearOf: 500 };
  const fit = (100 - 13.4) / 128;
  assert.ok(Math.abs(scorePillOpen(boxed).fit - fit) < 1e-9);
  close(scorePillBox(1, 0, boxed), { x: 846.2 - 236 * fit, w: 236 * fit, h: 86.6 });
  close(scorePillRow(3, 0, 1, fit), { x: 8 * fit, y: (26 + 3 * 24) * fit, scale: fit });
  close(scorePillRow(3, 1, 1, fit), { y: 46 + 3 * 38, scale: 1.2 });
  assert.equal(scorePillOpen({ ...boxed, clearOf: 400 }).fit, 1, "room inboard at 400: the panel moves instead");
  close(scorePillBox(1, 0, { ...boxed, clearOf: 700 }), { x: 700, w: 146.2 });
  close(scorePillBox(1, 0, { ...boxed, rows: 2, clearOf: 700 }), { x: 700, w: 146.2 });
});
