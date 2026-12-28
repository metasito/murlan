import { test } from "node:test";
import assert from "node:assert/strict";
import {
  carriedIds,
  carriedPose,
  carriedShadow,
  closedFan,
  DRAG_SLOP,
  firstGap,
  homeOf,
  homeTurn,
  leanOf,
  NO_OFFSET,
  playLine,
  pressSide,
  releaseOf,
  travelOf,
} from "../../components/table/handCarry.ts";
import { HELD_SCALE } from "../../components/handLayout.ts";
import { moveCard } from "../../components/handOrder.ts";

const near = (got: number, want: number, what = "") => assert.ok(Math.abs(got - want) < 1e-6, `${what} ${got} is not ${want}`);
const FREE = { held: false, along: false, throws: true };

test("only a clear climb takes cards up without the hold", () => {
  assert.equal(travelOf(0, -20, FREE), "throw");
  assert.equal(travelOf(12, -20, FREE), "throw");
  assert.equal(travelOf(18, -20, FREE), "throw", "the pile is a diagonal away from the hand's ends");
  assert.equal(travelOf(20, -20, FREE), null, "a drag that crosses as much as it climbs is not one");
  assert.equal(travelOf(0, -DRAG_SLOP, FREE), null, "nor is a thumb's wobble");
  assert.equal(travelOf(0, 30, FREE), null, "nor is a drag down");
  assert.equal(travelOf(0, -60, { ...FREE, throws: false }), null, "nor anything where a drag plays nothing");
});

test("a touch that has slid or panned never takes a card up", () => {
  assert.equal(travelOf(20, 0, FREE), "along");
  assert.equal(travelOf(20, -80, { ...FREE, along: true }), null);
});

test("after the hold any travel arranges, and none below the slop does", () => {
  assert.equal(travelOf(DRAG_SLOP - 1, 1 - DRAG_SLOP, { ...FREE, held: true }), null);
  assert.equal(travelOf(DRAG_SLOP, 0, { ...FREE, held: true }), "arrange");
  assert.equal(travelOf(0, -60, { ...FREE, held: true }), "arrange");
});

test("a picked card brings the picked group in hand order, another card comes alone", () => {
  const hand = ["a", "b", "c", "d"];
  assert.deepEqual(carriedIds(hand, "c", ["d", "a", "c"]), ["a", "c", "d"]);
  assert.deepEqual(carriedIds(hand, "b", ["d", "a"]), ["b"]);
});

test("letting go", () => {
  const at = { canceled: false, pastLine: true, onTurn: true };
  assert.equal(releaseOf("throw", at), "play");
  assert.equal(releaseOf("throw", { ...at, pastLine: false }), "return");
  assert.equal(releaseOf("arrange", at), "play");
  assert.equal(releaseOf("arrange", { ...at, onTurn: false }), "reorder", "off turn a card being arranged is still arranged");
  assert.equal(releaseOf("arrange", { ...at, pastLine: false }), "reorder");
  for (const travel of ["throw", "arrange"] as const) assert.equal(releaseOf(travel, { ...at, canceled: true }), "return");
});

test("the line stands on the cloth between the hand and the pile", () => {
  const line = playLine({ visibleH: 90, cardH: 120, ceiling: 190 });
  assert.ok(line < -90 && line > -190, `${line}`);
  assert.ok(Number.isFinite(playLine({ visibleH: 90, cardH: 120, ceiling: Infinity })));
  assert.equal(playLine({ visibleH: 90, cardH: 120, ceiling: 60 }), -90, "a pile lower than the hand leaves it at the hand's top");
});

test("a closed fan is centred on the card under the finger, and stays small", () => {
  for (const [count, grabbed] of [[1, 0], [2, 1], [5, 3], [13, 0]]) {
    const fan = closedFan(count, grabbed, 80);
    assert.equal(fan.length, count);
    near(fan[grabbed].dx, 0);
    near(fan[grabbed].dy, 0);
    assert.ok(fan[count - 1].dx - fan[0].dx <= 80 * 1.5 + 1e-6);
    assert.ok(Math.abs(fan[0].rot) <= 12 + 1e-6);
  }
  near(closedFan(1, 0, 80)[0].rot, 0);
});

test("a card leans into its speed, and never past eight degrees", () => {
  assert.equal(leanOf(0), 0);
  assert.ok(leanOf(300) > 0 && leanOf(300) < 8);
  assert.equal(leanOf(1e6), 8);
  assert.equal(leanOf(-1e6), -8);
});

test("a card sent home turns into its way there", () => {
  assert.ok(homeTurn(-40) < 0 && homeTurn(40) > 0);
  assert.ok(Math.abs(homeTurn(400)) <= 8);
});

test("a press tips a card towards the finger", () => {
  const strips = { lefts: [100], widths: [40] };
  assert.equal(pressSide(strips, 0, 100), -1);
  assert.equal(pressSide(strips, 0, 120), 0);
  assert.equal(pressSide(strips, 0, 400), 1);
});

test("the gap opens where the cards came out", () => {
  const hand = ["a", "b", "c", "d", "e"];
  for (const [at, ids] of [[2, ["c"]], [3, ["b", "d"]], [0, ["a", "e"]]] as const) {
    const gap = firstGap(hand, at, ids);
    const back = moveCard(hand, ids, gap);
    if (ids.length === 1) assert.deepEqual(back, hand);
    assert.equal(gap, hand.slice(0, at).filter((id) => !(ids as readonly string[]).includes(id)).length);
  }
});

test("a carried card is in its place at 0, at the finger at 1, and in its new slot when put down", () => {
  const rest = { tx: 3, ty: -4, rot: 2, scale: 1 };
  const home = homeOf({ restX: 50, bottom: -30, rot: 0 }, 120);
  const hold = { x: 10, y: -200, dx: 5, dy: 7, rot: 6 };
  const carry = { by: 0, hold, lean: 0, land: NO_OFFSET };
  assert.deepEqual(carriedPose(rest, home, carry), rest);
  const up = carriedPose(rest, home, { ...carry, by: 1 });
  near(home.dx + up.tx, 15);
  near(home.dy + up.ty, -193);
  near(up.rot, 6);
  near(up.scale, HELD_SCALE);
  assert.deepEqual(carriedPose(rest, home, { ...carry, land: { dx: 40, dy: 1, rot: -3 } }), { tx: 43, ty: -3, rot: -1, scale: 1 });
});

test("a lean turns a carried card about the finger", () => {
  const hold = { x: 0, y: 0, dx: 0, dy: 50, rot: 0 };
  const p = carriedPose({ tx: 0, ty: 0, rot: 0, scale: 1 }, { dx: 0, dy: 0 }, { by: 1, hold, lean: 8, land: NO_OFFSET });
  near(Math.hypot(p.tx, p.ty), 50);
  assert.ok(p.tx < 0, "its foot trails the way it is going");
  near(p.rot, 8);
});

test("a shadow grows with height and is gone in the hand", () => {
  assert.equal(carriedShadow(0, -500, 100), 0);
  assert.ok(carriedShadow(1, -20, 100) < carriedShadow(1, -80, 100));
  assert.equal(carriedShadow(1, -500, 100), 1);
});

test("a group put down keeps its own order in one place", () => {
  assert.deepEqual(moveCard(["a", "b", "c", "d", "e"], ["d", "b"], 2), ["a", "c", "b", "d", "e"]);
  assert.deepEqual(moveCard(["a", "b", "c"], ["a", "b"], 9), ["c", "a", "b"]);
});
