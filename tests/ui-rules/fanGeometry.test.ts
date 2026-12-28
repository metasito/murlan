// tests/ui-rules/fanGeometry.test.ts — a seat's held hand: every count drawn, the side hands mirrored, every hand upright
// before its own player's face and short of its eyes, off the table's rim, and the bounds hold any count. Where the browser draws them is tests/e2e/fanGeometry.spec.ts's.
import { test } from "node:test";
import assert from "node:assert/strict";
import { CARD_BACK_H, CARD_BACK_W } from "../../components/cardFaceModel.ts";
import { keyScale, seatDisc } from "../../components/seatLayout.ts";
import { fanBacks } from "../../components/table/cardRects.ts";
import { drawnFanBounds, fanCorners, fanSpread, flattened, handShift, heldFan, onPage, pageBox, REST, stoodIn } from "../../components/fanGeometry.ts";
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

const middleOf = (corners: [number, number][]) => [0, 1].map((axis) => corners.reduce((sum, corner) => sum + corner[axis]!, 0) / 4) as [number, number];
const SIDES = ["top", "left", "right"] as const;

/** Where a figure's eyes end, under its medal's middle, in shares of the medal. */
const EYES = 0.18;

test("a hand is held up under its player's eyes: heads over feet, its middle card the highest, no card before the eyes in any pose", () => {
  for (const side of SIDES)
    for (const n of COUNTS) {
      const { backs, grip } = heldFan(side, n, 1);
      assert.equal(grip.x, 0, `${side}: held off to one side`);
      const heads = backs.map(({ corners: [a, b] }) => (a[1] + b[1]) / 2);
      backs.forEach(({ corners: [a, b, c, d] }, i) => assert.ok((a[1] + b[1]) / 2 < (c[1] + d[1]) / 2, `${side} ${n}, back ${i} lies head down`));
      if (n > 2) assert.ok(heads[Math.floor(n / 2)]! < Math.min(heads[0]!, heads.at(-1)!), `${side} ${n}: no arch`);
      for (const pose of [REST, { lift: 1, low: 0 }, { lift: 0, low: 1 }]) {
        const highest = Math.min(...fanCorners({ dx: 0, dy: 0 }, side, n, 1, pose).flat().map(([, y]) => y));
        assert.ok(highest > EYES * seatDisc(1), `${side} ${n}, lift ${pose.lift}: a card reaches ${highest}`);
      }
    }
});

test("the feet meet: the cards of a full hand stand closer under the grip than one card is wide", () => {
  for (const side of SIDES) {
    const { backs } = heldFan(side, 13, 1);
    const feet = backs.map(({ corners: [, , c, d] }) => [(c[0] + d[0]) / 2, (c[1] + d[1]) / 2] as const);
    for (const [x, y] of feet) assert.ok(Math.hypot(x, y) < 0.2 * backs[0]!.w, `${side}: a foot stands at ${x}, ${y}`);
  }
});

test("a hand opens to 116 degrees at a full one and flattens as cards leave", () => {
  assert.deepEqual([13, 9, 6, 3, 1].map((n) => Math.round(fanSpread(n))), [116, 92, 65, 29, 0]);
  for (let n = 2; n <= 27; n++) assert.ok(fanSpread(n) >= fanSpread(n - 1) && (n < 3 || fanSpread(n) / (n - 1) <= fanSpread(n - 1) / (n - 2)), `${n} cards`);
});

test("the front card stands at the pile's end of a side hand", () => {
  for (const [side, toPile] of [["left", 1], ["right", -1]] as const) {
    const { backs } = heldFan(side, 9, 1);
    assert.ok(toPile * middleOf(backs.at(-1)!.corners)[0] > toPile * middleOf(backs[0]!.corners)[0], side);
  }
});

test("the last card is held apart: larger than a hand's, up out of it, and nearly upright", () => {
  for (const side of SIDES) {
    const [last, one] = [heldFan(side, 1, 1).backs[0]!, heldFan(side, 2, 1).backs[0]!];
    assert.ok(last.h > 1.1 * one.h);
    const head = (back: typeof last) => Math.min(...back.corners.map(([, y]) => y));
    assert.ok(head(last) < head(one) - (side === "top" ? 1 : 3), `${side}: its head stands at ${head(last)}, a hand's at ${head(one)}`);
    assert.ok(Math.abs(last.turn) > 1 && Math.abs(last.turn) < 6, `${side}: turned ${last.turn}`);
  }
});

/** `clothOf`'s, of components/table/clothRect.ts. */
const CLOTH = { rimW: 576, rim: 14, corner: 88 };

test("no card of a side hand touches the table's rim", () => {
  let tightest = { by: Infinity, at: "" };
  for (const { width, height } of WINDOWS)
    for (const [name, insets] of Object.entries(INSETS)) {
      const { rim, anchors, seatPoint, scale } = tableLayout({ width, height, insets });
      const corner = CLOTH.corner * (rim.w / CLOTH.rimW) + CLOTH.rim;
      const outside = (x: number, y: number) => {
        const fromSide = Math.min(x - rim.x, rim.x + rim.w - x);
        if (fromSide >= corner || y - rim.y >= corner) return -Math.min(fromSide, y - rim.y);
        return Math.hypot(corner - fromSide, corner - (y - rim.y)) - corner;
      };
      for (const side of ["left", "right"] as const)
        for (let n = 1; n <= 18; n++)
          for (const pose of [REST, { lift: 1, low: 0 }, { lift: 0, low: 1 }])
            for (const [x, y] of fanCorners(seatPoint(side), side, n, scale, pose).flat()) {
              const by = outside(anchors.pile.x + x, anchors.pile.y + y);
              if (by < tightest.by) tightest = { by, at: `${side}, ${n} cards, ${width}x${height} ${name}` };
            }
    }
  assert.ok(tightest.by >= 1, `${tightest.by.toFixed(1)} pt off the rim: ${tightest.at}`);
});

test("a short hand opens wider per card than a full one", () => {
  const spread = (n: number) => {
    const xs = heldFan("top", n, 1).backs.map((b) => (b.corners[0][0] + b.corners[1][0]) / 2);
    return Math.abs(xs.at(-1)! - xs[0]!) / (n - 1);
  };
  assert.ok(spread(4) > spread(13));
});

test("drawnFanBounds is the most of every count's a seat is ever dealt", () => {
  const b = drawnFanBounds(1.2);
  for (const n of [...COUNTS.filter((n) => n <= 20), 20]) {
    const top = fanCorners({ dx: 0, dy: 0 }, "top", n, 1.2).flat();
    const left = fanCorners({ dx: 0, dy: 0 }, "left", n, 1.2).flat();
    assert.ok(Math.max(...top.map(([, y]) => y)) <= b.topReach + 0.01, `top reach at ${n}`);
    assert.ok(Math.max(...top.map(([x]) => x)) - Math.min(...top.map(([x]) => x)) <= b.topW + 0.01, `top width at ${n}`);
    assert.ok(Math.max(...left.map(([x]) => x)) <= b.sideReach + 0.01, `side reach at ${n}`);
    assert.ok(Math.max(...left.map(([, y]) => y)) <= b.sideFoot + 0.01, `side foot at ${n}`);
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

test("a back on a page lies flat, no corner of it further than a third of a point from where its perspective puts it, and half a point more where it stands on whole ones", () => {
  for (const side of ["top", "left", "right"] as const)
    for (const count of [1, 2, 13, 18])
      for (const back of heldFan(side, count, 1).backs) {
        const box = pageBox(back);
        const [a, b, c, d, x, y] = onPage(box, back.corners) as [number, number, number, number, number, number];
        const upright = Math.abs(b) < 1e-6;
        [[-1, -1], [1, -1], [1, 1], [-1, 1]].forEach(([i, k], n) => {
          const [px, py] = [(i! * box.w) / 2, (k! * box.h) / 2];
          const off = Math.hypot(box.x + box.w / 2 + a * px + c * py + x - back.corners[n]![0], b * px + d * py + y - back.corners[n]![1]);
          assert.ok(off < (upright ? 5 / 6 : 1 / 3), `${side}, ${count} held: corner ${n} is ${off.toFixed(3)} off`);
        });
      }
});

test("an upright back on a page has its sides on whole points, and is as wide as it is held to within half of one", () => {
  let upright = 0;
  for (let scale = 0.8; scale < 2; scale += 0.013)
    for (const count of [3, 9, 13])
      for (const back of heldFan("top", count, scale).backs) {
        const box = pageBox(back);
        const [along, tilt, , , x] = onPage(box, back.corners) as [number, number, number, number, number];
        const [drawn] = fanBacks({ x: 0, y: 0 }, [back], handShift(REST, 1));
        const wide = drawn!.w;
        assert.ok(Number.isInteger(box.x) && Number.isInteger(box.w), `${count} at ${scale}: a box off the points`);
        if (Math.abs(tilt) > 1e-6) continue;
        upright++;
        assert.ok(Math.abs(along * box.w - wide) <= 0.5, `${count} at ${scale}: ${along * box.w} wide, held ${wide}`);
        assert.ok(Number.isInteger(box.x + x), `${count} at ${scale}: its side stands at ${box.x + x}`);
      }
  assert.ok(upright > 200, `only ${upright} upright`);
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

test("a back is the game's own card back", () => {
  const { w, h } = heldFan("top", 13, 1).backs[0]!;
  near(w / h, CARD_BACK_W(1) / CARD_BACK_H(1), "its proportions");
});

test("a held card's shadow falls on the one behind it, and the last card's straight down", () => {
  for (const [side, outward] of [["top", -1], ["left", -1], ["right", 1]] as const) {
    for (const { casts } of heldFan(side, 6, 1).backs) assert.ok(casts[1]!.x * outward > 0 && casts[1]!.y > 0, side);
    const [contact, fall] = heldFan(side, 1, 1).backs[0]!.casts;
    assert.deepEqual([contact!.x, contact!.y, fall!.x], [0, 0, 0]);
    assert.ok(fall!.y > 2, side);
  }
});

test("the light is above: the front card the clearest of the middle ones, every foot in shade, none darker than half", () => {
  for (const side of SIDES) {
    const lights = heldFan(side, 13, 1).backs.map((b) => b.light);
    for (const { dark, foot, head } of lights) assert.ok(dark >= 0 && head >= 0 && foot > dark && dark + foot < 0.6, `${side}: ${dark} ${foot}`);
    assert.ok(lights[0]!.dark > lights[6]!.dark, `${side}: the last card is as light as the middle one`);
  }
});
