// The wall of a room and the cloth of a table are one plane: one rim round both at every moment, and no gap under it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { LIES, PIECES, pieceBox, pieceOnto, sheetAt, sheetOf, tableLit, tableSheet, wallDown, wallOnto, wallPose, type Sheet } from "../../components/table/wallModel.ts";
import { roomCloth } from "../../components/parts/roomCloth.ts";
import { tableLayout } from "../../components/tableLayout.ts";

const NONE = { top: 0, left: 0, right: 0, bottom: 0 };
const WINDOWS = [
  { width: 667, height: 375 },
  { width: 874, height: 402 },
  { width: 1024, height: 768 },
  { width: 1440, height: 900 },
  { width: 1920, height: 1080 },
];
const steps = Array.from({ length: 41 }, (_, i) => i / 40);
const at = (window: { width: number; height: number }) => ({ wall: sheetOf(roomCloth(window)), table: tableSheet(tableLayout({ ...window, insets: NONE }).rim) });
type Moved = ReturnType<typeof wallOnto>;
const put = (m: Moved, x: number, y: number) => {
  const [tx, ty, sx, sy] = m.map((op) => Object.values(op)[0] as number);
  return [tx + x * sx, ty + y * sy];
};
const near = (a: number, b: number, what: string) => assert.ok(Math.abs(a - b) < 1e-6, `${what}: ${a}, not ${b}`);

test("standing it is the room as it was, and lying down the table as it is", () => {
  for (const window of WINDOWS) {
    const { wall, table } = at(window);
    const up = wallOnto(wall, sheetAt(wallDown(0), wall, table, window.height));
    assert.deepEqual(put(up, 0, 0).concat(put(up, window.width, window.height)).map(Math.round), [0, 0, window.width, window.height]);
    assert.deepEqual([wallPose(0, 400).lean, wallPose(0, 400).wall], [0, 1]);
    for (const piece of PIECES) {
      const [tx, ty, sx, sy] = pieceOnto(piece, table, sheetAt(wallDown(1), wall, table, window.height)).map((op) => Object.values(op)[0] as number);
      for (const [v, rest] of [[tx, 0], [ty, 0], [sx, 1], [sy, 1]]) near(v, rest, `${piece} at rest`);
    }
    assert.ok(Math.abs(wallPose(wallDown(1), 400).lean) < 1e-9 && wallPose(1, 400).wall === 0);
  }
});

test("the wall's rim is the table's at every moment", () => {
  for (const window of WINDOWS) {
    const { wall, table } = at(window);
    for (const k of steps) {
      const sheet = sheetAt(k, wall, table, window.height);
      const [left, top] = put(wallOnto(wall, sheet), wall.x, wall.y);
      const [right, foot] = put(wallOnto(wall, sheet), wall.right, wall.foot);
      for (const [a, b] of [[left, sheet.x], [top, sheet.y], [right, sheet.right], [foot, sheet.foot]]) near(a, b, `the wall at ${k}`);
    }
  }
});

test("the table's pieces meet edge to edge, whatever becomes of the sheet", () => {
  for (const window of WINDOWS) {
    const { wall, table } = at(window);
    for (const k of steps) {
      const box = (piece: (typeof PIECES)[number]) => {
        const { x, y, w, h } = pieceBox(piece, table);
        const [tx, ty, sx, sy] = pieceOnto(piece, table, sheetAt(k, wall, table, window.height)).map((op) => Object.values(op)[0] as number);
        return { x: x + tx, y: y + ty, right: x + tx + w * sx, foot: y + ty + h * sy };
      };
      const [floor, middle, left, right, top, corner] = [box("floor"), box("middle"), box("left"), box("right"), box("top"), box("topLeft")];
      near(top.foot, middle.y, "the top on the middle");
      near(left.right, middle.x, "the left on the middle");
      near(right.x, middle.right, "the right on the middle");
      near(corner.foot, left.y, "the corner on the left");
      near(corner.right, top.x, "the corner on the top");
      for (const [a, b] of [[floor.x, corner.x], [floor.y, corner.y], [floor.right, right.right], [floor.foot, middle.foot]]) near(a, b, "the floor's own rim under the pieces'");
      assert.ok(middle.right > middle.x && middle.foot > middle.y && left.foot > left.y);
    }
  }
});

test("its foot never comes up into the window, and the lights come once it lies still", () => {
  for (const window of WINDOWS) {
    const { wall, table } = at(window);
    const seen = (sheet: Sheet, k: number) => {
      const { lean, perspective } = wallPose(k, window.height);
      const [from, a] = [sheet.foot - window.height / 2, (lean * Math.PI) / 180];
      return window.height / 2 + (from * Math.cos(a)) / (1 - (from * Math.sin(a)) / perspective);
    };
    for (const k of steps) assert.ok(seen(sheetAt(k, wall, table, window.height), k) >= wall.foot - 1, `${window.width}: ${k}`);
  }
  for (const gone of steps) assert.ok(tableLit(gone) === 0 || wallDown(gone) === 1);
  assert.equal(wallDown(LIES), 1);
});
