import { test } from "node:test";
import assert from "node:assert/strict";
import { ARRIVAL_FOR, bringToTable, hung, lookedDown, roomPose, seatPose, tablePose, takeArrival, type TableArrival } from "../../components/table/arrivalModel.ts";
import { DEAL_FLIGHT_MS, DEAL_GATE_OFFSET_MS, dealLeaveMs } from "../../lib/timeline/dealTimeline.ts";

const TALL = 400;
const FROM = { x: 560, y: 160, w: 84 };
const TO = { x: 420, y: 42, w: 60 };
const ROOM: TableArrival = { mode: "offline", seats: [null, { x: 518, y: 99, w: 84 }] };
const frames = Array.from({ length: ARRIVAL_FOR / 16 }, (_, i) => i * 16);

test("a table takes the room it came out of once, and only a room that has just let go", (t) => {
  assert.equal(takeArrival(), null);
  bringToTable(ROOM);
  assert.equal(takeArrival(), ROOM);
  assert.equal(takeArrival(), null);
  bringToTable(ROOM);
  const later = performance.now() + 5_000;
  t.mock.method(performance, "now", () => later);
  assert.equal(takeArrival(), null);
});

test("the room starts as it was left and ends out of sight, with the table lying at rest under the camera", () => {
  assert.equal(Math.abs(roomPose(lookedDown(0), TALL).y), 0);
  assert.equal(roomPose(lookedDown(0), TALL).scale, 1);
  assert.ok(roomPose(lookedDown(ARRIVAL_FOR), TALL).y <= -TALL);
  assert.deepEqual(tablePose(lookedDown(ARRIVAL_FOR), TALL), { y: 0, scale: 1, lean: 0 });
});

test("the table's upper edge never parts from the room's lower one", () => {
  for (const at of frames) assert.ok(tablePose(lookedDown(at), TALL).y <= TALL + roomPose(lookedDown(at), TALL).y + 0.2 * TALL, `${at} ms`);
});

test("everyone starts in their portrait, turns over once half way, and sits at their own place before the first card lands", () => {
  const seated = DEAL_GATE_OFFSET_MS + dealLeaveMs(0, 0) + DEAL_FLIGHT_MS;
  for (const order of [0, 1, 2, 3]) {
    const first = seatPose(0, order, FROM, TO);
    assert.deepEqual([first.dx, first.portrait, first.turn, first.seated], [FROM.x - TO.x, 1, 0, false]);
    const last = seatPose(seated, order, FROM, TO);
    assert.ok(Math.abs(last.dx) + Math.abs(last.dy) < 1e-9 && last.medal === 1 && Math.abs(last.turn) === 0 && last.seated, `seat ${order}`);
    const swaps = frames.filter((at, i) => i > 0 && seatPose(at, order, FROM, TO).seated !== seatPose(frames[i - 1], order, FROM, TO).seated);
    assert.equal(swaps.length, 1);
    assert.ok(Math.abs(seatPose(swaps[0], order, FROM, TO).turn) > 80);
  }
});

test("what hangs from the top edge is out of sight until the table stands, and then in its place", () => {
  assert.equal(hung(300), 0);
  assert.ok(Math.abs(hung(ARRIVAL_FOR) - 1) < 1e-9);
});
