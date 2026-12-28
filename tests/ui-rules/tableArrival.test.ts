import { test } from "node:test";
import assert from "node:assert/strict";
import { ARRIVAL_FOR, bringToTable, seatPose, type Sits, takeArrival, type TableArrival, written } from "../../components/table/arrivalModel.ts";
import { DEAL_FLIGHT_MS, DEAL_GATE_OFFSET_MS, dealLeaveMs } from "../../lib/timeline/dealTimeline.ts";

const SITS: Sits[] = ["top", "left", "right"];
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

test("everyone starts in their portrait, turns over once half way, and sits at their own place before the first card lands", () => {
  const seated = DEAL_GATE_OFFSET_MS + dealLeaveMs(0, 0, 14) + DEAL_FLIGHT_MS;
  for (const sits of SITS) {
    const first = seatPose(0, sits, FROM, TO);
    assert.deepEqual([first.dx, first.portrait, first.turn, first.seated], [FROM.x - TO.x, 1, 0, false]);
    const last = seatPose(seated, sits, FROM, TO);
    assert.ok(Math.abs(last.dx) + Math.abs(last.dy) < 1e-9 && last.medal === 1 && Math.abs(last.turn) === 0 && last.seated, `seat ${sits}`);
    const all = Array.from({ length: ARRIVAL_FOR }, (_, at) => at);
    const swaps = all.filter((at, i) => i > 0 && seatPose(at, sits, FROM, TO).seated !== seatPose(all[i - 1], sits, FROM, TO).seated);
    assert.equal(swaps.length, 1);
    assert.ok(Math.abs(seatPose(swaps[0], sits, FROM, TO).turn) > 80);
  }
});

test("nobody turns before they stand at their seat, and all sit down on one frame", () => {
  const seated = (at: number, sits: Sits) => seatPose(at, sits, FROM, TO).medal === 1 && seatPose(at, sits, FROM, TO).turn === 0;
  for (const sits of SITS) {
    const turning = seatPose(frames.find((at) => seatPose(at, sits, FROM, TO).turn !== 0)!, sits, FROM, TO);
    assert.ok(Math.hypot(turning.dx, turning.dy) < FROM.w * 0.2, `${sits} turns ${turning.dx}, ${turning.dy} from its seat`);
  }
  const down = SITS.map((sits) => [...frames, ARRIVAL_FOR].find((at) => at > 300 && seated(at, sits)));
  assert.equal(new Set(down).size, 1, `they sit down at ${down.join()} ms`);
});

test("two who change sides never stand in each other's place as they pass", () => {
  const [w, tall] = [93, 130];
  const at = (x: number, y: number) => ({ x, y, w });
  const [right, left] = [{ from: at(368, 142), to: { x: 778, y: 132, w: 74 } }, { from: at(644, 142), to: { x: 96, y: 132, w: 74 } }];
  const frame = (sits: Sits, one: typeof right, t: number) => {
    const { dx, dy, portrait } = seatPose(t, sits, one.from, one.to);
    return { x: one.to.x + dx, y: one.to.y + dy, w: w * portrait, h: tall * portrait };
  };
  for (const t of frames) {
    const [a, b] = [frame("right", right, t), frame("left", left, t)];
    const [across, down] = [(a.w + b.w) / 2 - Math.abs(a.x - b.x), (a.h + b.h) / 2 - Math.abs(a.y - b.y)];
    assert.ok(across <= 0 || down < tall * 0.45, `${t} ms: ${Math.round(across)} by ${Math.round(down)} over each other`);
  }
});

test("what is written comes last, all of it in the last of the way, and stands at its end", () => {
  assert.equal(written(ARRIVAL_FOR * 0.75), 0);
  assert.equal(written(ARRIVAL_FOR), 1);
});
