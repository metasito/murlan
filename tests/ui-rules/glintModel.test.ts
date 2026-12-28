// How the viewer's lamp passes over the hand's lacquer: once, card after card, and from the side it came from.
import { test } from "node:test";
import assert from "node:assert/strict";
import { glintMs, glintOn } from "../../components/table/glintModel.ts";

const STEPS = Array.from({ length: 201 }, (_, i) => i / 200);
const peak = (i: number, n: number, side: "left" | "right", fromRight: boolean) => STEPS.reduce((best, t) => (glintOn(i, n, t, fromRight)[side] > glintOn(i, n, best, fromRight)[side] ? t : best), 0);

test("every card of any hand is dark before and after, and lit once in full on both of its sides", () => {
  for (const n of [1, 2, 7, 18])
    for (let i = 0; i < n; i++)
      for (const t of [0, 1]) {
        assert.deepEqual(glintOn(i, n, t, false), { left: 0, right: 0 });
        for (const side of ["left", "right"] as const) assert.ok(glintOn(i, n, peak(i, n, side, false), false)[side] > 0.98, `card ${i} of ${n}, ${side}`);
      }
});

test("it goes from card to card, on each first along the edges it comes to, and the other way from a seat on the right", () => {
  for (const fromRight of [false, true]) {
    const [near, far] = fromRight ? (["right", "left"] as const) : (["left", "right"] as const);
    const order = fromRight ? [4, 3, 2, 1, 0] : [0, 1, 2, 3, 4];
    order.forEach((i, k) => {
      assert.ok(peak(i, 5, near, fromRight) < peak(i, 5, far, fromRight));
      if (k > 0) assert.ok(peak(i, 5, near, fromRight) > peak(order[k - 1], 5, near, fromRight));
    });
  }
});

test("each card stands lit long enough to be seen, and the light is past the hand before it holds anyone up", () => {
  for (const n of [4, 8, 11, 13, 18]) {
    const ms = glintMs(n);
    const lit = Array.from({ length: Math.round(ms) }, (_, t) => glintOn(1, n, t / ms, false)).filter(({ left, right }) => Math.max(left, right) > 0.5).length;
    assert.ok(ms <= 1400 && lit >= 180 && lit <= 300, `${n} cards: ${Math.round(ms)} ms, each lit ${lit}`);
  }
});

test("no more than a few cards are lit at a time", () => {
  for (const t of STEPS) assert.ok(Array.from({ length: 13 }, (_, i) => glintOn(i, 13, t, false)).filter(({ left, right }) => Math.max(left, right) > 0.3).length <= 4);
});
