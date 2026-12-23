// tests/ui-rules/handBeats.test.ts — which beat a seat's event plays, and that a hand at the peak of any beat keeps the
// table's rules (TABLE_RULES) as it does at rest: off every name, badge, note and pile, on every phone and safe area.
import { test } from "node:test";
import assert from "node:assert/strict";
import { fanCorners, heldFan } from "../../components/fanGeometry.ts";
import { drawnDisc, SEAT_COUNT, seatCountRise, type OpponentSide } from "../../components/seatLayout.ts";
import { beatFor, poseTransform, REST, type HandPose, type HandState } from "../../components/table/handBeats.ts";
import { brokenRules, tableRects, type Card, type RectName, type TableState } from "../../components/tableRects.ts";
import { INSETS, WINDOWS } from "../helpers/tableMatrix.ts";

const HELD: HandState = { held: 9, dealing: false, onTurn: false, passed: false };
const to = (change: Partial<HandState>, from: Partial<HandState> = {}) => beatFor({ ...HELD, ...from }, { ...HELD, ...change });
const SIDES: [OpponentSide, RectName][] = [["top", "fanTop"], ["left", "fanLeft"], ["right", "fanRight"]];

test("each event plays its own beat, and nothing else plays one", () => {
  assert.equal(to({}), null);
  assert.equal(to({ held: 13, dealing: true }), null, "the count climbs while the deal lands");
  assert.equal(to({ onTurn: false }, { onTurn: true }), null, "a turn that ends without a play");
  assert.ok(to({}, { dealing: true })!.open < 1, "the dealt hand opens");
  assert.ok(to({ onTurn: true })!.lift > 0, "the turn lifts toward the pile");
  assert.ok(to({ passed: true })!.lift < 0, "a pass draws back");
  assert.equal(to({ passed: false }, { passed: true }), null);
});

test("a play recoils over the turn it ends, harder the more cards leave, up to five", () => {
  const recoil = (cards: number) => to({ held: 9 - cards }, { onTurn: true })!;
  assert.ok(recoil(1).lift < 0);
  assert.ok(recoil(5).lift < recoil(1).lift && recoil(5).open < recoil(1).open);
  assert.deepEqual(recoil(8), recoil(5));
});

test("at rest a hand's pose is no transform at all", () => {
  for (const [side] of SIDES)
    assert.deepEqual(poseTransform(side, REST, 0.8).map((t) => Object.values(t)[0]! + 0), [0, 0, 1, 1]);
});

const PEAKS: HandPose[] = [to({}, { dealing: true })!, to({ onTurn: true })!, to({ passed: true })!, to({ held: 8 })!, to({ held: 4 })!];

function posed(card: Card, grip: { x: number; y: number }, side: OpponentSide, pose: HandPose, scale: number): Card {
  const t = Object.assign({}, ...poseTransform(side, pose, scale)) as { translateX: number; translateY: number; scaleX: number; scaleY: number };
  return card.map(([x, y]) => [grip.x + t.translateX + (x - grip.x) * t.scaleX, grip.y + t.translateY + (y - grip.y) * t.scaleY] as const);
}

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
            chips: { combo: [], turn: [], note: pile ? undefined : [{ runs: [{ run: "text:exchange.pillNothing" }] }] },
          };
          const table = tableRects({ width, height, insets, locale: "it", state });
          const { layout } = table;
          for (const pose of PEAKS) {
            const drawn = { rects: { ...table.rects }, cards: { ...table.cards } };
            for (const [side, name] of SIDES) {
              const grip = heldFan(side, cards, layout.scale).grip;
              const from = layout.seatPoint(side);
              const at = { x: layout.anchors.pile.x + from.dx + grip.x, y: layout.anchors.pile.y + from.dy + grip.y };
              const moved = table.cards[name]!.map((card) => posed(card, at, side, pose, layout.scale));
              const [xs, ys] = [0, 1].map((axis) => moved.flat().map((p) => p[axis]!));
              drawn.cards[name] = moved;
              drawn.rects[name] = { x: Math.min(...xs!), y: Math.min(...ys!), w: Math.max(...xs!) - Math.min(...xs!), h: Math.max(...ys!) - Math.min(...ys!) };
              looked++;
            }
            for (const rule of brokenRules({ ...table, ...drawn }))
              broken.add(`${rule}: ${width}x${height} ${inset}, ${cards} cards, pile ${pile}, lift ${pose.lift.toFixed(2)} open ${pose.open.toFixed(2)}`);
          }
        }
  const badgeFoot = drawnDisc(1) / 2 - seatCountRise("top", 1, SEAT_COUNT);
  for (const cards of [1, 5, 9, 13])
    for (const pose of PEAKS) {
      const top = Math.min(...fanCorners({ dx: 0, dy: 0 }, "top", cards, 1).flatMap((card) => posed(card, heldFan("top", cards, 1).grip, "top", pose, 1)).map((p) => p[1]));
      if (top < badgeFoot) broken.add(`fanTop overlaps its count badge: ${cards} cards, lift ${pose.lift}`);
    }
  assert.ok(looked > 1000, `only ${looked} hands looked at`);
  assert.deepEqual([...broken].slice(0, 20), [], `${broken.size} broken`);
});
