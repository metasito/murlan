// tests/ui-rules/handBeats.test.ts — which beat a seat's event plays, and that a hand at the peak of any beat keeps the
// table's rules (TABLE_RULES) as it does at rest: off every name, badge, note and pile, on every phone and safe area.
import { test } from "node:test";
import assert from "node:assert/strict";
import { fanCorners, handShift, REST, type HandPose } from "../../components/fanGeometry.ts";
import type { OpponentSide } from "../../components/seatLayout.ts";
import { beatFor, type HandState } from "../../components/table/handBeats.ts";
import { brokenRules, tableRects, type RectName, type TableState } from "../../components/tableRects.ts";
import { INSETS, WINDOWS } from "../helpers/tableMatrix.ts";

const HELD: HandState = { held: 9, dealing: false, onTurn: false, passed: false };
const to = (change: Partial<HandState>, from: Partial<HandState> = {}) => beatFor({ ...HELD, ...from }, { ...HELD, ...change });
const SIDES: [OpponentSide, RectName][] = [["top", "fanTop"], ["left", "fanLeft"], ["right", "fanRight"]];

test("each event plays its own beat, and nothing else plays one", () => {
  assert.equal(to({}), null);
  assert.equal(to({ held: 13, dealing: true }), null, "the count climbs while the deal lands");
  assert.equal(to({ onTurn: false }, { onTurn: true }), null, "a turn that ends without a play");
  assert.ok(to({}, { dealing: true })!.lift > 0, "the dealt hand is taken up");
  assert.ok(to({ onTurn: true })!.lift > 0, "the turn holds the hand up");
  assert.equal(to({ passed: true }), null, "a pass lets the hand down and leaves it there");
  assert.equal(to({ passed: false }, { passed: true }), null);
});

test("a play recoils over the turn it ends, harder the more cards leave, up to five", () => {
  const recoil = (cards: number) => to({ held: 9 - cards }, { onTurn: true })!;
  assert.ok(recoil(1).lift < 0);
  assert.ok(recoil(5).lift < recoil(1).lift);
  assert.deepEqual(recoil(8), recoil(5));
});

test("at rest a hand's pose is no transform at all", () => {
  assert.deepEqual(handShift(REST, 1), { s: 1, dy: 0 });
});

const peak = (beat: { lift: number } | null): HandPose => ({ ...REST, lift: beat!.lift });
const PEAKS: HandPose[] = [peak(to({}, { dealing: true })), peak(to({ onTurn: true })), peak(to({ held: 8 })), peak(to({ held: 4 })), { ...REST, low: 1 }];

test("a lift brings a hand nearer and up, a recoil draws it back, and a pass lets it down as it is", () => {
  for (const [side] of SIDES)
    for (const pose of PEAKS) {
      const middle = (posed: HandPose) => fanCorners({ dx: 0, dy: 0 }, side, 9, 1, posed)[4]!;
      const [now, rest] = [middle(pose), middle(REST)];
      const width = ([a, b]: [number, number][]) => Math.hypot(a![0] - b![0], a![1] - b![1]);
      assert.equal(Math.sign(width(now) - width(rest)), Math.sign(pose.lift), `${side}, lift ${pose.lift}`);
      if (pose.lift !== 0) assert.equal(Math.sign(rest[0]![1] - now[0]![1]), Math.sign(pose.lift), `${side}, lift ${pose.lift}: its head`);
      if (pose.low) assert.ok(now[0]![1] > rest[0]![1] + 2, `${side}: a hand let down stands no lower`);
    }
});

test("at the peak of every beat a hand keeps the table's rules", () => {
  const broken = new Set<string>();
  let looked = 0;
  for (const { width, height } of WINDOWS)
    for (const [inset, insets] of Object.entries(INSETS))
      for (const cards of [1, 5, 7, 13])
        for (const pile of [0, 5, 13]) {
          const seat = { name: "Besnik", cards, badge: { kind: "reconnecting", seconds: 60 } as const };
          const state: TableState = {
            seats: { top: seat, left: seat, right: seat },
            hand: { cards: 13, onTurn: false, faceDown: false },
            pile,
            chips: { turn: [], note: pile ? undefined : [{ runs: [{ run: "text:exchange.pillNothing" }] }] },
          };
          const table = tableRects({ width, height, insets, locale: "it", state });
          const { layout } = table;
          for (const pose of PEAKS) {
            const drawn = { rects: { ...table.rects }, cards: { ...table.cards } };
            for (const [side, name] of SIDES) {
              const { pile } = layout.anchors;
              const moved = fanCorners(layout.seatPoint(side), side, cards, layout.scale, pose).map((card) => card.map(([x, y]) => [pile.x + x, pile.y + y] as const));
              const [xs, ys] = [0, 1].map((axis) => moved.flat().map((p) => p[axis]!));
              drawn.cards[name] = moved;
              drawn.rects[name] = { x: Math.min(...xs!), y: Math.min(...ys!), w: Math.max(...xs!) - Math.min(...xs!), h: Math.max(...ys!) - Math.min(...ys!) };
              looked++;
            }
            for (const rule of brokenRules({ ...table, ...drawn }))
              broken.add(`${rule}: ${width}x${height} ${inset}, ${cards} cards, pile ${pile}, lift ${pose.lift.toFixed(2)} low ${pose.low}`);
          }
        }
  assert.ok(looked > 1000, `only ${looked} hands looked at`);
  assert.deepEqual([...broken].slice(0, 20), [], `${broken.size} broken`);
});
