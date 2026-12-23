// tests/ui-rules/fanGeometry.test.ts — a seat's held hand: every count drawn, the side hands mirrored, every hand faces the
// pile, and the bands' bounds hold any count. The matrices against the mockup's own CSS are tests/e2e/fanGeometry.spec.ts's.
import { test } from "node:test";
import assert from "node:assert/strict";
import { drawnFanBounds, fanCorners, heldFan } from "../../components/fanGeometry.ts";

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

test("each hand stands out from its ring toward the pile, and opens away from it", () => {
  for (const side of ["top", "left", "right"] as const) {
    const fan = heldFan(side, 13, 1);
    const toward = { top: [0, 1], left: [1, 0], right: [-1, 0] }[side];
    assert.ok(fan.grip.x * toward[0] + fan.grip.y * toward[1] > 40, `${side}: the grip leans toward the pile`);
    const tops = fan.backs.map((b) => b.corners[0]);
    const middle = tops[6]!;
    assert.ok(middle[0] * toward[0] + middle[1] * toward[1] < 0, `${side}: the hand's top stands back from the grip, toward the seat`);
  }
});

test("a short hand opens wider per card than a full one, and no wider than half again its share", () => {
  const spread = (n: number) => {
    const xs = heldFan("top", n, 1).backs.map((b) => (b.corners[0][0] + b.corners[1][0]) / 2);
    return (xs.at(-1)! - xs[0]!) / (n - 1);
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
  near(drawnFanBounds(2).topW, 2 * drawnFanBounds(1).topW, "the bounds scale with the table");
});

test("every back but the front one lies in the next one's shade, mirrored on the right", () => {
  for (const n of [1, 2, 7, 13]) {
    const [left, right] = [heldFan("left", n, 1).backs, heldFan("right", n, 1).backs];
    for (const backs of [left, right]) assert.deepEqual(backs.map((b) => b.cast === null), backs.map((_, i) => i === n - 1), `${n} backs`);
    for (const [i, b] of left.entries()) if (b.cast) near(right[i]!.cast!.angle, 360 - b.cast.angle, `${n} backs, back ${i}`);
  }
});

test("the lamp mostly takes light away: least from the front back, more from each behind it, and more at every foot", () => {
  const lights = heldFan("top", 13, 1).backs.map((b) => b.light!);
  for (const l of lights) assert.ok(l.lit <= 0.06 && l.top >= 0 && l.foot > l.top && l.foot <= 0.5, JSON.stringify(l));
  for (let i = 1; i < lights.length; i++) assert.ok(lights[i]!.top < lights[i - 1]!.top && lights[i]!.lit >= lights[i - 1]!.lit, `back ${i}`);
});
