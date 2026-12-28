// The deal's pool of views: as many as legs are ever in the air at once, each carrying one at a time (#1259).
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { dealCards, type Player } from "../../lib/game/gameEngine.ts";
import { BACK_SCALE, CARD_BACK_H } from "../../components/cardFaceModel.ts";
import { heldFan } from "../../components/fanGeometry.ts";
import { arrangeOpponents } from "../../components/seatLayout.ts";
import { tableLayout, type Seating } from "../../components/tableLayout.ts";
import { dealLegs, dealSlots, legAt, type DealLeg } from "../../components/table/dealSlots.ts";

const LAYOUT = tableLayout({ width: 844, height: 390, insets: { top: 0, bottom: 0, left: 0, right: 0 } });

const seatingOf = (seats: number): Seating => {
  const players: Player[] = dealCards(seats).hands.map((hand, i) => ({ id: `p${i}`, name: `P${i}`, hand, type: "human" }));
  return { viewerSeat: 0, players, opponents: arrangeOpponents(players, 0) };
};

const legsAt = (seats: number) => {
  const seating = seatingOf(seats);
  const counts = seating.players.map((p) => ("hand" in p ? p.hand.length : 0));
  return dealLegs(LAYOUT, seating, { key: 1, offsetMs: 300, counts });
};

const inAir = (leg: DealLeg, t: number) => leg.leaveMs < t && t < leg.leaveMs + leg.flightMs;

function busiest(legs: readonly DealLeg[]): number {
  const edges = [...new Set(legs.flatMap((l) => [l.leaveMs, l.leaveMs + l.flightMs]))].sort((a, b) => a - b);
  let most = 0;
  for (let i = 1; i < edges.length; i++) {
    const t = (edges[i - 1] + edges[i]) / 2;
    most = Math.max(most, legs.filter((l) => inAir(l, t)).length);
  }
  return most;
}

describe("the deal's pool of views", () => {
  test("hands a view on at the instant its leg lands and the next leaves, drawing neither twice", () => {
    const to = { dx: 0, dy: -100, rot: 0, scale: 1 };
    const first = { key: "a", leaveMs: 0, flightMs: 100, to };
    const next = { key: "b", leaveMs: 100, flightMs: 100, to };
    const slots = dealSlots([next, first]);
    assert.deepEqual(slots, [[first, next]]);
    assert.equal(legAt(slots[0], 100), first);
    assert.equal(inAir(first, 100) || inAir(next, 100), false);
    assert.equal(legAt(slots[0], 100.5), next);
  });

  for (const [seats, legCount] of [[2, 14], [3, 36], [4, 40]] as const) {
    test(`${seats} players: one view per leg in the air at the busiest instant, at most half the legs`, () => {
      const legs = legsAt(seats);
      const slots = dealSlots(legs);
      assert.equal(legs.length, legCount);
      assert.equal(slots.length, busiest(legs));
      assert.ok(slots.length * 2 <= legs.length);
    });

    test(`${seats} players: every leg flies once, and no view carries two at once`, () => {
      const legs = legsAt(seats);
      const slots = dealSlots(legs);
      assert.deepEqual(slots.flat().map((l) => l.key).sort(), legs.map((l) => l.key).sort());
      for (const slot of slots) {
        for (let i = 1; i < slot.length; i++) assert.ok(slot[i].leaveMs >= slot[i - 1].leaveMs + slot[i - 1].flightMs);
      }
    });

    test(`${seats} players: at every instant each leg in the air is the one its view poses`, () => {
      const legs = legsAt(seats);
      const slots = dealSlots(legs);
      const end = Math.max(...legs.map((l) => l.leaveMs + l.flightMs));
      for (let t = 0; t <= end + 16; t += 1) {
        const posed = slots.map((slot) => legAt(slot, t)).filter((l) => inAir(l, t));
        assert.deepEqual(posed.map((l) => l.key).sort(), legs.filter((l) => inAir(l, t)).map((l) => l.key).sort(), `t=${t}`);
      }
    });
  }

  test("a leg lands on its own back of the hand it fills, at the size that back is held", () => {
    const counts = [13, 13, 13, 13];
    const legs = dealLegs(LAYOUT, seatingOf(4), { key: 1, offsetMs: 0, counts });
    for (const [seat, side] of [[1, "right"], [2, "top"], [3, "left"]] as const) {
      const { backs, grip } = heldFan(side, 13, LAYOUT.stands[side]);
      const at = LAYOUT.seatPoint(side);
      backs.forEach((back, i) => {
        const { to } = legs.find((l) => l.key === `1-${seat}-${i}`)!;
        const middle = [0, 1].map((axis) => back.corners.reduce((sum, corner) => sum + corner[axis]!, 0) / 4);
        assert.ok(Math.hypot(to.dx - at.dx - grip.x - middle[0]!, to.dy - at.dy - grip.y - middle[1]!) < 1e-9, `${side} ${i}: lands off its back`);
        assert.equal(to.rot, back.turn);
        assert.ok(Math.abs(to.scale * CARD_BACK_H(LAYOUT.scale * BACK_SCALE) - back.h) < 1e-9, `${side} ${i}: lands ${to.scale} of its size`);
      });
    }
  });
});
