// The lamp's light over the viewer's hand: one picture that fits the fan, whatever the number of its cards.
import { test } from "node:test";
import assert from "node:assert/strict";
import { handCardSize } from "../../components/cardFaceModel.ts";
import { layoutHandRow } from "../../components/handLayout.ts";
import { curveOf, fanClip, lightAt, lightPicture, litFan } from "../../components/table/handLightModel.ts";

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

test("the picture covers the whole fan from the light's first place to its last, and is gone there", () => {
  for (const { n, fan } of HANDS) {
    const { height, band } = lightPicture(fan);
    const [first, last] = [lightAt(0, fan.h), lightAt(1, fan.h)];
    assert.ok(first.y - band <= 0 && first.y - band + height >= fan.h, `${n} cards: part of the fan is bare at first`);
    assert.ok(first.y > fan.h && last.y < 0 && last.opacity === 0, `${n} cards`);
  }
});

test("a card's head is never darker as the light comes than it was before, nor its rank made pale", () => {
  const { fan } = HANDS[2];
  const { stops, band, centre, reach } = lightPicture(fan);
  const seen = (share: number, y: number) => {
    const { y: middle, opacity } = lightAt(share, fan.h);
    const to = (centre - (band + y - middle)) / reach;
    const i = Math.max(1, stops.findIndex((s) => s.at >= to));
    const k = (to - stops[i - 1].at) / (stops[i].at - stops[i - 1].at);
    const of = (v: (s: (typeof stops)[number]) => number) => v(stops[i - 1]) + (v(stops[i]) - v(stops[i - 1])) * k;
    const a = opacity * Math.max(0, of((s) => s.a));
    return { white: 255 * (1 - a) + a * of((s) => s.rgb[1]), ink: 20 * (1 - a) + a * of((s) => s.rgb[1]) };
  };
  const [head, foot] = [0.12 * fan.h, 0.95 * fan.h];
  const before = seen(0, head).white;
  for (let share = 0; share <= 1; share += 0.02) {
    assert.ok(seen(share, head).white >= before - 6, `at ${share.toFixed(2)} of the way: ${seen(share, head).white.toFixed(0)}, from ${before.toFixed(0)}`);
    assert.ok(seen(share, head).ink < 20 + 28, `at ${share.toFixed(2)} of the way a black rank is ${seen(share, head).ink.toFixed(0)}`);
  }
  assert.ok(seen(0, foot).white < before && seen(0.6, foot).white > 250, "the foot begins in more shade, and is in full light behind the band");
});
