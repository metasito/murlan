import { DEAL_FLIGHT_MS, dealLeaveMs } from "../../lib/timeline/dealTimeline.ts";
import { BACK_SCALE, CARD_BACK_H } from "../cardFaceModel.ts";
import { fanSlots, heldCardH } from "../fanGeometry.ts";
import { OPPONENT_SIDES as SLOTS, seatDirection } from "../seatLayout.ts";
import { fanCard } from "./throws.ts";
import type { Seating, TableLayout } from "../tableLayout.ts";

/** One card's flight from the pile to an opponent's seat, on the deal's clock. */
export interface DealLeg {
  key: string;
  /** When it leaves the pile, in ms after the deal started. */
  leaveMs: number;
  flightMs: number;
  /** Its place in the whole hand it is dealt into, from the pile, and its size there as a share of its size leaving it. */
  to: { dx: number; dy: number; rot: number; scale: number };
}


/** A seat's place in the deal's order behind the viewer: null for the viewer. */
export function dealSlotOf(seat: number, viewerSeat: number, players: number): number | null {
  const dir = seatDirection(seat, viewerSeat, players);
  return dir === "bottom" ? null : SLOTS.indexOf(dir);
}

/** Every opponent card's leg, round-robin, and at a table only watched every seat's, to the seat itself: `counts` by seat index. */
export function dealLegs(layout: TableLayout, seating: Seating, deal: { key: number; offsetMs: number; counts: readonly number[] }): DealLeg[] {
  const rounds = Math.max(...deal.counts);
  if (layout.watched) {
    return seating.players.flatMap((_, seat) => {
      const slot = dealSlotOf(seat, seating.viewerSeat, seating.players.length);
      const { x, y } = fanCard(seatDirection(seat, seating.viewerSeat, seating.players.length), seat, layout, seating);
      const scale = heldCardH("top", layout.stands.top) / CARD_BACK_H(layout.scale * BACK_SCALE);
      return Array.from({ length: deal.counts[seat] }, (_, round) => ({
        key: `${deal.key}-${seat}-${round}`,
        leaveMs: deal.offsetMs + dealLeaveMs(round, slot, rounds),
        flightMs: DEAL_FLIGHT_MS,
        to: { dx: x, dy: y, rot: 0, scale },
      }));
    });
  }
  return SLOTS.flatMap((side, slot) => {
    const o = seating.opponents[side];
    if (!o) return [];
    const held = heldCardH(side, layout.stands[side]) / CARD_BACK_H(layout.scale * BACK_SCALE);
    return fanSlots(layout.seatPoint(side), side, deal.counts[o.seat], layout.stands[side]).map(({ x, y, rot }, round) => ({
      key: `${deal.key}-${o.seat}-${round}`,
      leaveMs: deal.offsetMs + dealLeaveMs(round, slot, rounds),
      flightMs: DEAL_FLIGHT_MS,
      to: { dx: x, dy: y, rot, scale: held },
    }));
  });
}

/**
 * The legs shared out over views, each view's legs in leaving order: a leg takes the first view
 * whose last leg has landed. Dealt by leaving time, that needs no more views than legs are ever in
 * the air at once.
 */
export function dealSlots(legs: readonly DealLeg[]): DealLeg[][] {
  const slots: DealLeg[][] = [];
  for (const leg of [...legs].sort((a, b) => a.leaveMs - b.leaveMs)) {
    const free = slots.find((slot) => slot[slot.length - 1].leaveMs + slot[slot.length - 1].flightMs <= leg.leaveMs);
    if (free) free.push(leg);
    else slots.push([leg]);
  }
  return slots;
}

/** The leg a view poses at `clockMs`: the last to have left, else its first. */
export function legAt(slot: readonly DealLeg[], clockMs: number): DealLeg {
  "worklet";
  let leg = slot[0];
  for (let i = 1; i < slot.length && slot[i].leaveMs < clockMs; i++) leg = slot[i];
  return leg;
}
