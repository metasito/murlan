// tests/ui-rules/fanGeometry.test.ts — a seat's fan of backs: every count drawn, the side hands mirrored, every hand's heads
// toward the pile, and the bounds hold any count. Where the browser draws them is tests/e2e/fanGeometry.spec.ts's.
import { test } from "node:test";
import assert from "node:assert/strict";
import { keyScale } from "../../components/seatLayout.ts";
import { drawnFanBounds, FAN, fanCorners, heldFan } from "../../components/fanGeometry.ts";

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

test("each hand stands off its medal toward the pile, its heads further than its feet", () => {
  for (const side of ["top", "left", "right"] as const) {
    const fan = heldFan(side, 13, 1);
    const [tx, ty] = { top: [0, 1], left: [1, 0], right: [-1, 0] }[side] as [number, number];
    const along = ([x, y]: readonly [number, number]) => x * tx + y * ty;
    assert.ok(Math.abs(along([fan.grip.x, fan.grip.y]) - (side === "top" ? FAN.pinch.top : FAN.pinch.side)) < 1e-9, `${side}: the pinch stands toward the pile`);
    const [head, , , foot] = fan.backs[6]!.corners;
    assert.ok(along(head!) > along(foot!) && along(foot!) > 0, `${side}: the middle card's head faces the pile`);
  }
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

test("a back is the design's size at the reference scale", () => {
  const { w, h } = heldFan("top", 13, 1).backs[0]!;
  assert.deepEqual([w, h], [28, 39]);
});
