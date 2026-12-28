// The lamp's light over the viewer's hand: one picture that fits the fan, whatever the number of its cards.
import { test } from "node:test";
import assert from "node:assert/strict";
import { handCardSize } from "../../components/cardFaceModel.ts";
import { layoutHandRow } from "../../components/handLayout.ts";
import { curveOf, fanClip, lightAt, lightFrom, lightPicture, litFan } from "../../components/table/handLightModel.ts";

const RAISE = 6;
const HANDS = [1, 4, 11, 18].map((n) => {
  const row = layoutHandRow({ ids: Array.from({ length: n }, (_, i) => `${i}`), size: handCardSize(1, true, false), roomW: 540, availW: 640, ceiling: 160, raise: RAISE });
  return { n, row, fan: litFan(row, RAISE)! };
});

test("the light's upper edge runs along the cards' own, from the first to the last", () => {
  for (const { n, row, fan } of HANDS) {
    const clip = curveOf(fan);
    assert.ok(clip.height >= fan.h, `${n} cards: the light stops above the fan's foot`);
    for (const { restX, restY, rot } of row.cards) {
      const turn = (rot * Math.PI) / 180;
      const [x, y] = [restX - row.left + (Math.sin(turn) * row.size.h) / 2 - fan.x, restY - (Math.cos(turn) * row.size.h) / 2 - fan.zoneTop];
      const [a, b] = [clip.width / 2, clip.height / 2];
      const edge = b * (1 - Math.sqrt(1 - (x / a) ** 2));
      assert.ok(Math.abs(edge - y) < 2, `${n} cards: ${(edge - y).toFixed(1)} off the card at ${x.toFixed(0)}`);
    }
  }
});

test("its sides run down the outer cards' own, and the foot of the fan is in it", () => {
  for (const { n, row, fan } of HANDS) {
    const { left, right, curve } = fanClip(fan);
    const out = (p: { x: number; y: number }, box: typeof left) => {
      const turn = (box.turn * Math.PI) / 180;
      return { x: box.left + p.x * Math.cos(turn) - p.y * Math.sin(turn), y: box.top + p.x * Math.sin(turn) + p.y * Math.cos(turn) };
    };
    const last = row.cards[n - 1];
    const turn = (last.rot * Math.PI) / 180;
    for (const down of [-0.5, 0.2]) {
      const [x, y] = [row.size.w / 2, down * row.size.h];
      const edge = { x: last.restX - row.left + x * Math.cos(turn) - y * Math.sin(turn) - fan.x, y: last.restY + x * Math.sin(turn) + y * Math.cos(turn) - fan.zoneTop };
      const onSide = out(out({ x: right.width, y: (down + 0.5) * row.size.h }, right), left);
      assert.ok(Math.hypot(edge.x - onSide.x, edge.y - onSide.y) < 1.5, `${n} cards: ${(onSide.x - edge.x).toFixed(1)}, ${(onSide.y - edge.y).toFixed(1)} off the last card's side`);
    }
    const head = out(out(out({ x: curve.width / 2, y: 0 }, curve), right), left);
    assert.ok(Math.hypot(head.x, head.y) < 0.01, `${n} cards: the curve's head is at ${head.x}, ${head.y}`);
  }
});

const SIDES = ["right", "left", "top"] as const;
type Seen = { white: number; ink: number };
/** The paper and a black rank at `x`, `y` off the fan's head once the hand is `share` of its way. */
function seen({ w, h }: { w: number; h: number }, from: (typeof SIDES)[number] | null, share: number, x: number, y: number): Seen {
  const { reach, stops } = lightPicture({ w, h });
  const at = lightAt(share, w, h, from);
  const to = Math.min(1, Math.hypot(x - at.x, y - at.y) / reach);
  const i = Math.max(1, stops.findIndex((s) => s.at >= to));
  const k = (to - stops[i - 1].at) / (stops[i].at - stops[i - 1].at);
  const of = (v: (s: (typeof stops)[number]) => number) => v(stops[i - 1]) + (v(stops[i]) - v(stops[i - 1])) * k;
  const [a, c] = [of((s) => s.a), of((s) => s.rgb[1])];
  return { white: 255 * (1 - a) + a * c, ink: 20 * (1 - a) + a * c };
}
const STEPS = Array.from({ length: 101 }, (_, i) => i / 100);

test("the picture covers the whole fan from every seat, all the way", () => {
  for (const { n, fan } of HANDS)
    for (const from of [...SIDES, null])
      for (const share of [0, 0.5, 1]) {
        const picture = lightPicture(fan);
        const at = lightAt(share, fan.w, fan.h, from);
        const [x, y] = [at.x - picture.x, at.y - picture.y];
        assert.ok(x <= -fan.w / 2 && x + picture.width >= fan.w / 2 && y <= 0 && y + picture.height >= fan.h, `${n} cards, from ${from}, at ${share}`);
      }
});

test("each part of the fan catches the light by its place: first where it comes from, last at the other end", () => {
  for (const { n, fan } of HANDS) {
    const caught = (from: (typeof SIDES)[number], x: number, y: number) => STEPS.find((share) => seen(fan, from, share, x, y).white >= 225)!;
    const ends = 0.45 * fan.w;
    const across = (from: "right" | "left") => (from === "right" ? [ends, 0, -ends] : [-ends, 0, ends]).map((x) => caught(from, x, fan.h / 2));
    for (const from of ["right", "left"] as const) {
      const [near, middle, far] = across(from);
      assert.ok(near < middle && middle < far, `${n} cards from the ${from}: ${near}, ${middle}, ${far}`);
      assert.ok(caught(from, 0, 0) < caught(from, 0, fan.h), `${n} cards from the ${from}: the foot before the head`);
    }
    assert.deepEqual(across("right"), across("left"));
    assert.ok(caught("top", 0, 0) < caught("top", 0, fan.h) && caught("top", -ends, 0) === caught("top", ends, 0), `${n} cards from the top`);
  }
});

test("it rests over the fan's middle and falls off alike to both ends; it makes no rank pale and never darkens what it has yet to reach", () => {
  for (const { n, fan } of HANDS)
    for (const from of SIDES) {
      const rest = (x: number) => seen(fan, from, 1, x, fan.h / 2).white;
      const ends = 0.48 * fan.w;
      assert.ok(rest(0) > 250 && rest(0) > rest(ends) && rest(ends) > 232 && Math.abs(rest(ends) - rest(-ends)) < 1e-6, `${n} cards: ${rest(0)}, ${rest(ends)}`);
      for (const x of [-ends, 0, ends])
        for (const share of STEPS) {
          const now = seen(fan, from, share, x, 0.15 * fan.h);
          assert.ok(now.ink < 20 + 24 && now.white >= seen(fan, from, 0, x, 0.15 * fan.h).white - 1, `${n} cards from the ${from}, ${x.toFixed(0)} at ${share}: ${now.white.toFixed(0)}, ink ${now.ink.toFixed(0)}`);
        }
    }
});

test("it comes from the seat whose lamp hands it over, and from nowhere when nobody can say", () => {
  const dark = { bottom: 0, right: 0, top: 0, left: 0 };
  for (const from of SIDES) {
    assert.equal(lightFrom(null, { ...dark, [from]: 1 }), from, "it stands there still, as at the round's first play");
    assert.equal(lightFrom({ from, to: "bottom" }, { ...dark, bottom: 0.2, [from]: 0.8 }), from);
    assert.equal(lightFrom({ from, to: "bottom" }, { ...dark, bottom: 1 }), null, "the lamp burnt here all along: a trick of the viewer's own");
  }
  assert.equal(lightFrom(null, dark), null, "the first turn, a reload");
  for (const { fan } of HANDS) for (const share of STEPS) assert.deepEqual(lightAt(share, fan.w, fan.h, null), lightAt(1, fan.w, fan.h, "top"), "it travels nowhere");
});
