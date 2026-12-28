// What a throw decides, from the state it was thrown out of.
//
// JSX-free, runtime imports relative — docs/agents/checks.md, "Node's TypeScript loader".

import type { Card, Combination } from "@/lib/game/gameEngine";
import { isBombOrRoyal } from "../../lib/game/gameEngine.ts";
import { handCountOf } from "../../shared/protocol.ts";
import { CARD_H, FIELD_SCALE } from "../cardFaceModel.ts";
import { fanPoint, heldCardH } from "../fanGeometry.ts";
import type { CardFrom } from "../flightPose.ts";
import { seatDirection, type FlyDirection, type OpponentSide } from "../seatLayout.ts";
import { ownSlotFrom, pileScale, type Point, type Seating, type TableLayout } from "../tableLayout.ts";
import type { HandPoses } from "./useCardRects";

/** Where a card leaves or joins a seat's hand, from the pile, and its size there as a share of a card's at `FIELD_SCALE`. `gone`: how many left with it. */
export function fanCard(dir: OpponentSide, seat: number, layout: TableLayout, { players }: Seating, poses?: HandPoses, gone?: number): CardFrom {
  const player = players[seat];
  return { ...fanPoint(layout.seatPoint(dir), dir, layout.stands[dir], player ? handCountOf(player) : 0, poses?.get(dir)?.(), gone), scale: heldCardH(dir, layout.stands[dir]) / CARD_H(layout.scale * FIELD_SCALE) };
}

interface ThrownPlay {
  dir: FlyDirection;
  cards: Card[];
  /** Where each card starts, from the pile's centre: its own hand slot, or its seat's fan. */
  from: CardFrom[];
  /** Where it lands: the pile's centre, in window points. */
  pile: Point;
  /** Impact reads heavier for these. */
  heavy: boolean;
  /** The throw emptied the hand it came from, so the going-out catch is owed. */
  emptiedHand: boolean;
}

export function readThrownPlay(
  play: { combo: Combination; playedBy: number },
  layout: TableLayout,
  seating: Seating,
  handOrigins?: ReadonlyMap<string, CardFrom>,
  poses?: HandPoses
): ThrownPlay {
  const { combo, playedBy } = play;
  const { players } = seating;
  const dir = seatDirection(playedBy, seating.viewerSeat, players.length);
  const thrower = players[playedBy];
  const lands = pileScale(combo.cards.length) / FIELD_SCALE;
  const from = combo.cards.map((card) => {
    const at = dir === "bottom" ? ownSlotFrom(layout.seatPoint(dir), handOrigins?.get(card.id)) : fanCard(dir, playedBy, layout, seating, poses, combo.cards.length);
    return { ...at, scale: at.scale / lands };
  });
  return {
    dir,
    cards: combo.cards,
    heavy: isBombOrRoyal(combo),
    emptiedHand: !!thrower && handCountOf(thrower) === 0,
    from,
    pile: layout.anchors.pile,
  };
}
