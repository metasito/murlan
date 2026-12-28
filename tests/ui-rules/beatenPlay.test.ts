import { test } from "node:test";
import assert from "node:assert/strict";
import { beatenPose, fieldSlots, reachesPast } from "../../components/flightPose.ts";
import { fanCorners } from "../../components/fanGeometry.ts";
import { CARD_H, CARD_W } from "../../components/cardFaceModel.ts";
import { pileScale, tableLayout } from "../../components/tableLayout.ts";
import { cardsTouch, tableRects, type Card } from "../../components/tableRects.ts";
import type { FlyDirection } from "../../components/seatLayout.ts";

const NO_INSETS = { top: 0, bottom: 0, left: 0, right: 0 };
const DIRS: readonly FlyDirection[] = ["left", "top", "right", "bottom"];
/** The least air between a play on the felt and the viewer's hand at rest. */
const OVER_HAND = 10;
const FROM_ONE_TO_FIVE = [1, 2, 3, 4, 5];
/** Lying beaten, and at the far end of the hardest knock. */
const POSES = [0, 1] as const;

function corners(cx: number, cy: number, w: number, h: number, rot: number): Card {
  const r = (rot * Math.PI) / 180;
  return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([sx, sy]) => [cx + (sx! * w * Math.cos(r) - sy! * h * Math.sin(r)) / 2, cy + (sx! * w * Math.sin(r) + sy! * h * Math.cos(r)) / 2] as const);
}

for (const [width, height] of [[844, 390], [667, 375]] as const) {
  const layout = tableLayout({ width, height, insets: NO_INSETS });
  const { scale, anchors, frame } = layout;
  const { hand } = tableRects({ width, height, insets: NO_INSETS, locale: "it", state: { seats: { top: null, left: null, right: null }, hand: { cards: 18, onTurn: true, faceDown: false }, pile: 5, chips: { turn: [] } } }).rects;
  const w = CARD_W(scale * pileScale(1));
  const h = CARD_H(scale * pileScale(1));
  const fans = (["top", "left", "right"] as const).flatMap((side) =>
    [1, 5, 13, 18].flatMap((count) => fanCorners(layout.seatPoint(side), side, count, layout.stands[side]).map((card) => ({ side, count, card: card as Card })))
  );

  test(`${width}x${height}: a play stands in the middle of the table or towards the side seat it came from, and a beaten one beside it meets no seat's hand`, () => {
    for (const n of FROM_ONE_TO_FIVE)
      for (const dir of DIRS) {
        const own = fieldSlots(n, dir, w, h, frame.fieldRoomW);
        assert.ok(Math.abs((own.slots[0]!.x + own.slots[n - 1]!.x) / 2 - own.at) < 1e-9 && Math.sign(own.at) === { left: -1, right: 1, top: 0, bottom: 0 }[dir] && Math.abs(own.slots[0]!.y + own.slots[n - 1]!.y) < 1e-9, `${n} from ${dir} stand off their place`);
        for (const over of FROM_ONE_TO_FIVE)
          for (const [knock, from] of POSES.flatMap((k) => DIRS.map((d) => [k, d] as const))) {
            const beyond = reachesPast(fieldSlots(over, from, w, h, frame.fieldRoomW), own);
            const pose = beatenPose(1, knock, { w, h, n, beyond });
            const r = (pose.rot * Math.PI) / 180;
            for (const s of own.slots) {
              const card = corners(pose.x + s.x * Math.cos(r) - s.y * Math.sin(r), pose.y + s.x * Math.sin(r) + s.y * Math.cos(r), w, h, s.rot + pose.rot);
              const met = fans.find((f) => cardsTouch(card, f.card));
              assert.equal(met && `${met.side}'s ${met.count}`, undefined, `${n} from ${dir} beaten by ${over} from ${from}, knocked ${knock}`);
              assert.ok(Math.max(...card.map(([, y]) => y)) + anchors.pile.y <= hand!.y - OVER_HAND, `${n} beaten by ${over} comes too near the viewer's hand`);
            }
          }
      }
  });
}
