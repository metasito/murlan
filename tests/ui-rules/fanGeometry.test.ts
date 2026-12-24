// tests/ui-rules/fanGeometry.test.ts — a seat's held hand: every count drawn, the side hands mirrored, every hand arched in
// toward its own player with its heads to the pile, and the bounds hold any count. Where the browser draws them is tests/e2e/fanGeometry.spec.ts's.
import { test } from "node:test";
import assert from "node:assert/strict";
import { CARD_BACK_H, CARD_BACK_W } from "../../components/cardFaceModel.ts";
import { keyScale, seatDisc } from "../../components/seatLayout.ts";
import { drawnFanBounds, FAN, fanCorners, flattened, heldFan, stoodIn } from "../../components/fanGeometry.ts";
import { tableLayout } from "../../components/tableLayout.ts";
import { INSETS, WINDOWS } from "../helpers/tableMatrix.ts";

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

const TOWARD = { top: [0, 1], left: [1, 0], right: [-1, 0] } as const;
const middleOf = (corners: [number, number][]) => [0, 1].map((axis) => corners.reduce((sum, corner) => sum + corner[axis]!, 0) / 4) as [number, number];

test("each hand is held out from its medal toward the pile, its cards' heads that way, clear of the medal", () => {
  for (const side of ["top", "left", "right"] as const) {
    const [tx, ty] = TOWARD[side];
    const along = ([x, y]: readonly [number, number]) => x * tx + y * ty;
    for (const n of COUNTS) {
      const fan = heldFan(side, n, 1);
      near(along([fan.grip.x, fan.grip.y]), (side === "top" ? FAN.out.top : FAN.out.side) * keyScale(1), `${side}: the hand stands toward the pile`);
      assert.ok(along([fan.grip.x, fan.grip.y]) + Math.min(...fan.backs.flatMap((back) => back.corners.map(along))) > seatDisc(1, side) / 2, `${side} ${n}: the hand lies on its own medal`);
    }
    const full = heldFan(side, 13, 1);
    const [ends, middle] = [full.backs[0]!, full.backs[6]!].map((back) => along(middleOf(back.corners)));
    assert.ok(middle! > ends! + 5, `${side}: the hand arches in toward its player`);
  }
});

test("a hand stands on the line from its player to the pile: its two ends mirror across it", () => {
  for (const side of ["top", "left", "right"] as const) {
    const across = side === "top" ? 0 : 1;
    for (const n of COUNTS.slice(1)) {
      const middles = heldFan(side, n, 1).backs.map((back) => middleOf(back.corners));
      middles.forEach((m, i) => {
        const facing = middles[n - 1 - i]!;
        assert.ok(Math.abs(m[across] + facing[across]) < 1.5 && Math.abs(m[1 - across]! - facing[1 - across]!) < 1.5, `${side} ${n}, back ${i}: ${m} against ${facing}`);
      });
    }
  }
});

test("the last card is held apart: larger than a hand's, and tipped", () => {
  const [last, one] = [heldFan("top", 1, 1).backs[0]!, heldFan("top", 2, 1).backs[0]!];
  assert.ok(last.h > 1.1 * one.h);
  const [a, b] = last.corners;
  assert.ok(Math.abs(Math.atan2(b![1] - a![1], b![0] - a![0])) > (5 * Math.PI) / 180, "it lies square");
});

test("a hand is held in depth: a card's head stands nearer the eye than its foot, and the card is drawn shorter than it is", () => {
  const { corners: [a, b, c, d], h } = heldFan("top", 13, 1).backs[6]!;
  const width = (p: [number, number], q: [number, number]) => Math.hypot(p[0] - q[0], p[1] - q[1]);
  assert.ok(width(c!, d!) > width(a!, b!) + 1, "the head, toward the pile, is no wider than the foot");
  assert.ok(width(a!, d!) < 0.95 * h, "the card lies flat");
});

/** `clothOf`'s, which components/table/tablePicture.tsx keeps beside the picture it measures. */
const CLOTH = { rimW: 576, rim: 14, corner: 88 };

test("every card of every hand shows cloth between it and the table's rim", () => {
  let tightest = { by: Infinity, at: "" };
  for (const { width, height } of WINDOWS)
    for (const [name, insets] of Object.entries(INSETS)) {
      const { rim, anchors, seatPoint, scale } = tableLayout({ width, height, insets });
      const u = rim.w / CLOTH.rimW;
      const cloth = { left: rim.x + CLOTH.rim * u, right: rim.x + rim.w - CLOTH.rim * u, top: rim.y + CLOTH.rim * u, corner: CLOTH.corner * u };
      const inside = (x: number, y: number) => {
        const [fromSide, fromTop] = [Math.min(x - cloth.left, cloth.right - x), y - cloth.top];
        if (fromSide >= cloth.corner || fromTop >= cloth.corner) return Math.min(fromSide, fromTop);
        return cloth.corner - Math.hypot(cloth.corner - fromSide, cloth.corner - fromTop);
      };
      for (const side of ["top", "left", "right"] as const)
        for (let n = 1; n <= 18; n++)
          for (const [x, y] of fanCorners(seatPoint(side), side, n, scale).flat()) {
            const by = inside(anchors.pile.x + x, anchors.pile.y + y);
            if (by < tightest.by) tightest = { by, at: `${side}, ${n} cards, ${width}x${height} ${name}` };
          }
    }
  assert.ok(tightest.by >= 3, `${tightest.by.toFixed(1)} pt of cloth: ${tightest.at}`);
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

test("a hand cards left starts closing up from where it stood: between the same two ends, no back changing size", () => {
  for (const side of ["top", "left", "right"] as const)
    for (const [was, now] of [[13, 12], [9, 4], [5, 2], [2, 1]] as const) {
      const [full, fewer] = [heldFan(side, was, 1), heldFan(side, now, 1)];
      const from = stoodIn(full, fewer);
      assert.equal(from.length, now);
      assert.deepEqual(from[0]!.corners, full.backs[0]!.corners);
      if (now > 1) assert.deepEqual(from.at(-1)!.corners, full.backs.at(-1)!.corners);
      for (const [i, { matrix: m, corners }] of from.entries()) {
        const { w, h } = fewer.backs[i]!;
        const [x, y] = [w / 2, h / 2];
        const d = m[3]! * x + m[7]! * y + m[15]!;
        near((m[0]! * x + m[4]! * y + m[12]!) / d, corners[2]![0], `${side}, ${was} to ${now}, back ${i}`);
        near((m[1]! * x + m[5]! * y + m[13]!) / d, corners[2]![1], `${side}, ${was} to ${now}, back ${i}`);
      }
    }
});

test("a back is the game's own card back, at the hand's size", () => {
  const { w, h } = heldFan("top", 13, 1).backs[0]!;
  near(h, FAN.cardH * keyScale(1), "height");
  near(w / h, CARD_BACK_W(1) / CARD_BACK_H(1), "its proportions");
});

test("a shadow falls down the screen however its back is turned", () => {
  for (const side of ["top", "left", "right"] as const)
    for (const n of [1, 6, 13])
      for (const { matrix: m, down } of heldFan(side, n, 1).backs) {
        const drawn = ([x, y]: [number, number]) => [(m[0]! * x + m[4]! * y + m[12]!) / (m[3]! * x + m[7]! * y + m[15]!), (m[1]! * x + m[5]! * y + m[13]!) / (m[3]! * x + m[7]! * y + m[15]!)] as const;
        const [from, to] = [drawn([0, 0]), drawn([down.x, down.y])];
        assert.ok(to[1] > from[1] && Math.abs(to[0] - from[0]) < 0.45 * (to[1] - from[1]), `${side} ${n}: ${to[0] - from[0]}, ${to[1] - from[1]}`);
      }
});

test("the light leaves a hand card by card: strongest near the front back, and none darker than half", () => {
  for (const side of ["top", "left", "right"] as const) {
    const lights = heldFan(side, 13, 1).backs.map((b) => b.light);
    const sheens = lights.map((l) => l.sheen);
    const brightest = sheens.indexOf(Math.max(...sheens));
    assert.ok(brightest >= 9, `${side}: the sheen stands at back ${brightest}`);
    for (let i = 1; i <= brightest; i++) assert.ok(sheens[i]! > sheens[i - 1]!, `${side}, back ${i}`);
    for (const { dark } of lights) assert.ok(dark >= 0 && dark < 0.5, `${side}: ${dark}`);
  }
});
