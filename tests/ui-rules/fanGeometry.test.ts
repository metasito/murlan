// tests/ui-rules/fanGeometry.test.ts — a seat's held hand: every count drawn, the side hands mirrored, every hand held
// toward the pile with its heads to its seat, and the bounds hold any count. Where the browser draws them is tests/e2e/fanGeometry.spec.ts's.
import { test } from "node:test";
import assert from "node:assert/strict";
import { CARD_BACK_H, CARD_BACK_W } from "../../components/cardFaceModel.ts";
import { keyScale, seatDisc } from "../../components/seatLayout.ts";
import { drawnFanBounds, FAN, fanCorners, flattened, heldFan } from "../../components/fanGeometry.ts";

const COUNTS = [1, 2, 3, 7, 13, 20];
const near = (a: number, b: number, what: string) => assert.ok(Math.abs(a - b) < 1e-6, `${what}: ${a} against ${b}`);

test("every count is drawn, back for back", () => {
  for (const side of ["top", "left", "right"] as const) for (const n of [0, ...COUNTS]) assert.equal(heldFan(side, n, 1).backs.length, n, `${side} ${n}`);
});

test("the right hand is the left's in a mirror", () => {
  for (const n of COUNTS) {
    const left = fanCorners({ dx: -300, dy: -10 }, "left", n, 1.3).flat();
    const right = fanCorners({ dx: 300, dy: -10 }, "right", n, 1.3).flat();
    const key = ([x, y]: [number, number]) => `${x.toFixed(4)},${y.toFixed(4)}`;
    assert.deepEqual(right.map(([x, y]) => key([-x, y])).sort(), left.map(key).sort(), `${n} backs`);
  }
});

test("each hand is held out from its medal toward the pile, and opens back toward the seat, clear of the medal", () => {
  for (const side of ["top", "left", "right"] as const) {
    const fan = heldFan(side, 13, 1);
    const [tx, ty] = { top: [0, 1], left: [1, 0], right: [-1, 0] }[side] as [number, number];
    const along = ([x, y]: readonly [number, number]) => x * tx + y * ty;
    const grip = along([fan.grip.x, fan.grip.y]);
    near(grip, (side === "top" ? FAN.grip.top : FAN.grip.side) * keyScale(1), `${side}: the pinch stands toward the pile`);
    const [head, , , foot] = fan.backs[6]!.corners;
    assert.ok(along(head!) < 0 && along(foot!) > 0, `${side}: the middle card's head faces its seat`);
    assert.ok(grip + Math.min(...fan.backs.flatMap((back) => back.corners.map(along))) > seatDisc(1, side) / 2, `${side}: the hand lies on its own medal`);
  }
});

test("a hand is held in depth: a card's head stands nearer the eye than its foot, and the card is drawn shorter than it is", () => {
  const [a, b, c, d] = heldFan("top", 1, 1).backs[0]!.corners;
  assert.ok(b![0] - a![0] > c![0] - d![0] + 1, "the head is no wider than the foot");
  assert.ok(d![1] - a![1] < 0.85 * heldFan("top", 1, 1).backs[0]!.h, "the card lies flat");
});

test("a short hand opens wider per card than a full one", () => {
  const spread = (n: number) => {
    const xs = heldFan("top", n, 1).backs.map((b) => (b.corners[0][0] + b.corners[1][0]) / 2);
    return Math.abs(xs.at(-1)! - xs[0]!) / (n - 1);
  };
  assert.ok(spread(4) > spread(13));
});

test("drawnFanBounds is the most of every count's", () => {
  const b = drawnFanBounds(1.2);
  for (const n of [...COUNTS, 52]) {
    const top = fanCorners({ dx: 0, dy: 0 }, "top", n, 1.2).flat();
    const left = fanCorners({ dx: 0, dy: 0 }, "left", n, 1.2).flat();
    assert.ok(Math.max(...top.map(([, y]) => y)) <= b.topReach + 0.01, `top reach at ${n}`);
    assert.ok(Math.max(...top.map(([x]) => x)) - Math.min(...top.map(([x]) => x)) <= b.topW + 0.01, `top width at ${n}`);
    assert.ok(Math.max(...left.map(([x]) => x)) <= b.sideReach + 0.01, `side reach at ${n}`);
    assert.ok(2 * Math.max(...left.map(([, y]) => Math.abs(y))) <= b.sideH + 0.01, `side height at ${n}`);
  }
  near(drawnFanBounds(2).topW, keyScale(2) * drawnFanBounds(1).topW, "the bounds scale with the table's furniture");
});

test("a flattened back is drawn exactly where it was, on the one plane every other back lies on", () => {
  const at = (m: number[], x: number, y: number) => [0, 1, 2, 3].map((r) => m[r]! * x + m[4 + r]! * y + m[12 + r]!);
  for (const side of ["top", "left", "right"] as const)
    for (const { matrix, w, h } of heldFan(side, 13, 1).backs) {
      const flat = flattened(matrix);
      assert.deepEqual([2, 6, 10, 14].map((i) => flat[i]), [0, 0, 1, 0], side);
      const sheared = flat[0]! * (flat[5]! * flat[15]! - flat[13]! * flat[7]!) - flat[4]! * (flat[1]! * flat[15]! - flat[13]! * flat[3]!) + flat[12]! * (flat[1]! * flat[7]! - flat[5]! * flat[3]!);
      assert.ok(Math.abs(sheared) > 0.01, `${side}: a matrix with no inverse draws nothing`);
      for (const [x, y] of [[-w / 2, -h], [w / 2, -h], [w / 2, 5], [-w / 2, 5]] as const) {
        const [drawn, was] = [at(flat, x, y), at(matrix, x, y)];
        assert.deepEqual([drawn[0], drawn[1], drawn[3]], [was[0], was[1], was[3]], side);
        assert.equal(drawn[2], 0, `${side}: off the plane`);
      }
    }
});

test("a back is the game's own card back, at the hand's size", () => {
  const { w, h } = heldFan("top", 13, 1).backs[0]!;
  near(h, FAN.cardH * keyScale(1), "height");
  near(w / h, CARD_BACK_W(1) / CARD_BACK_H(1), "its proportions");
});

test("every back but the front one lies in the next one's shade, mirrored on the right", () => {
  for (const n of [1, 2, 7, 13]) {
    const [left, right] = [heldFan("left", n, 1).backs, heldFan("right", n, 1).backs];
    for (const backs of [left, right]) assert.deepEqual(backs.map((b) => b.cast === null), backs.map((_, i) => i === n - 1), `${n} backs`);
    for (const [i, b] of left.entries()) if (b.cast) near(right[i]!.cast!.angle, 360 - b.cast.angle, `${n} backs, back ${i}`);
  }
});

test("the light mostly takes light away: least from the front back, more from each behind it, and more at every foot", () => {
  const lights = heldFan("top", 13, 1).backs.map((b) => b.light);
  for (const l of lights) assert.ok(l.lit <= 0.06 && l.top >= 0 && l.foot > l.top && l.foot <= 0.5, JSON.stringify(l));
  for (let i = 1; i < lights.length; i++) assert.ok(lights[i]!.top < lights[i - 1]!.top && lights[i]!.lit >= lights[i - 1]!.lit, `back ${i}`);
});
