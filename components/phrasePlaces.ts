// Where what a seat says stands on the table: the room a phrase's bubble keeps to and the corner of it the
// bubble hugs, clear of everything `tableRects` names, a chosen card's whole lift included; and a reaction's
// place at its sender.
//
// JSX-free, runtime imports relative — docs/agents/checks.md, "Node's TypeScript loader".

import { CARD_H, FIELD_SCALE } from "./cardFaceModel.ts";
import { drawnFanBounds } from "./fanGeometry.ts";
import type { Align } from "./flexAlign.ts";
import { keyScale, pastPhone, type FlyDirection } from "./seatLayout.ts";
import { PODIUM } from "./table/roundPodiumModel.ts";
import { clothOf } from "./table/clothRect.ts";
import type { Rect, TableLayout, TableStage } from "./tableLayout.ts";
import { FontSize, Spacing } from "../lib/tokens.ts";

export interface PhrasePlace {
  room: Rect;
  across: Align;
  down: Align;
  /** Where the speaker's name goes, for one whose seat does not say it. */
  named: "beside" | "over" | null;
  /** The side of the bubble its tail leaves for the speaker; `room` leaves the tail its place. */
  tail: "left" | "right" | "foot" | null;
}

/** `least` below a table of `under` furniture. */
const PHRASE_FS = { at: 14.5, least: 13, under: 0.95 };
/** What the OS text size may add to a phrase, which starts larger than the table's other words. */
export const PHRASE_GROWS = 1.1;
const LINE = 1.15;
/** How far a side seat's figure, its hat the widest, reaches inboard of its medal's middle, in shares of the medal. */
const FIGURE_IN = 0.76;
/** How far a tilted card of the pile reaches over the pile's own height, at scale 1. */
const PILE_TILT_OUT = 4;
/** How far a bubble's tail stands out of it. */
export const PHRASE_TAIL = 6;

/** The bubble's type and padding, and its speaker's name. */
export function phraseSet(scale: number): { fontSize: number; lineHeight: number; padX: number; padY: number; name: { fontSize: number; lineHeight: number } } {
  const u = keyScale(scale);
  const fontSize = u < PHRASE_FS.under ? PHRASE_FS.least : PHRASE_FS.at * u;
  return { fontSize, lineHeight: fontSize * LINE, padX: Spacing.sm, padY: Spacing.xs, name: { fontSize: FontSize.xs, lineHeight: FontSize.xs * LINE } };
}

const BOARD_ORDER: readonly FlyDirection[] = ["bottom", "left", "top", "right"];

/** How far in from a side seat's middle its figure and its hand reach over the cloth. */
const sideIn = ({ scale, seats }: Pick<TableLayout, "scale" | "seats">) => Math.max(drawnFanBounds(scale).sideReach, FIGURE_IN * seats.left.w) + Spacing.xs;
/** How far the pile reaches from its middle, up and down. */
const pileHalf = (scale: number) => CARD_H(scale * FIELD_SCALE) / 2 + PILE_TILT_OUT * scale;
const topHalf = (scale: number) => drawnFanBounds(scale).topW / 2 + Spacing.xs;

export function phrasePlace(layout: TableLayout, dir: FlyDirection, stage: TableStage, watching: boolean): PhrasePlace {
  const { scale, window, frame, anchors, handWindow, furniture: u } = layout;
  const gap = Spacing.xs;

  if (stage === "board") {
    const board = layout.matchBoard.box;
    const x = frame.leftPad + gap;
    const y = board.y + board.h + gap;
    const column = (window.width - frame.rightPad - gap - x) / BOARD_ORDER.length;
    return { room: { x: x + BOARD_ORDER.indexOf(dir) * column, y, w: column, h: window.height - frame.bottomPad - y }, across: "center", down: "center", named: "over", tail: null };
  }

  // Everybody stands on the cloth: beside it, two on either side of the table, each on their own.
  if (stage === "result") {
    const { lineHeight, padY, name } = phraseSet(scale);
    const h = (2 * lineHeight + name.lineHeight) * PHRASE_GROWS + 2 * padY;
    const cloth = clothOf(layout.rim);
    const kept = PODIUM.edge.x * u - gap;
    const onLeft = dir === "left" || dir === "bottom";
    const y = (onLeft ? layout.chipsBottom : Math.max(layout.chipsBottom, layout.sentence.y + layout.sentence.h)) + gap;
    const [x0, x1] = onLeft ? [frame.leftPad + gap, cloth.x + kept] : [cloth.x + cloth.w - kept, window.width - frame.rightPad - gap];
    return { room: { x: x0, y: dir === "left" || dir === "top" ? y : y + h, w: x1 - x0, h }, across: "center", down: "center", named: "over", tail: null };
  }

  const { lineHeight, padY } = phraseSet(scale);
  // The cloth over the pile. Its lowest line is the side seats', up to the table's middle under the top seat's hand; the top seat's phrase has what is over that, beside its hand.
  if (dir !== "bottom") {
    const lineH = lineHeight * PHRASE_GROWS + 2 * padY;
    const sidesY = anchors.pile.y - pileHalf(scale) - Spacing.xxs - lineH;
    const topY = layout.topRow.y + layout.topRow.h + Spacing.xxs;
    const inboard = sideIn(layout) + PHRASE_TAIL;
    const mid = anchors.top.x;
    if (dir === "top") {
      const x = anchors.left.x + inboard;
      return { room: { x, y: topY, w: mid - topHalf(scale) - PHRASE_TAIL - x, h: sidesY - Spacing.xxs - topY }, across: "flex-end", down: "flex-start", named: null, tail: "right" };
    }
    const w = mid - gap - anchors.left.x - inboard;
    return dir === "left"
      ? { room: { x: anchors.left.x + inboard, y: sidesY, w, h: lineH }, across: "flex-start", down: "center", named: null, tail: "left" }
      : { room: { x: anchors.right.x - inboard - w, y: sidesY, w, h: lineH }, across: "flex-end", down: "center", named: null, tail: "right" };
  }

  // Over the left end of the hand, under the pile: its tail goes down into the fall of the hand.
  const h = 2 * (lineHeight + padY);
  return {
    room: { x: handWindow.x, y: layout.handZone.y + Spacing.xxs - h, w: anchors.pile.x - handWindow.x, h },
    across: "flex-start",
    down: "flex-end",
    named: watching ? "beside" : null,
    tail: "foot",
  };
}

export interface ReactionPlace {
  x: number;
  y: number;
  size: number;
  /** Where the sender's name goes, for one whose seat does not say it. */
  named: "beside" | "under" | null;
  /** The way it comes from its sender, as a share of its size. */
  from: { x: number; y: number };
}

/** Where there is less room: the share it takes of the frame it pops off, and of the cloth between a side seat and the top one's hand. */
const REACTION = { size: 48, name: 18, ofStand: 0.52, ofCloth: 0.31 };
/** A reaction's middle in from the right end of its sender's frame on the podium and down from its top: off the shoulder, clear of the face. */
const OFF_SHOULDER = { x: 6, y: 12 };
const FROM = { bottom: { x: 0, y: 0.3 }, top: { x: 0.3, y: -0.1 }, left: { x: -0.3, y: 0 }, right: { x: 0.3, y: 0 } } as const satisfies Record<FlyDirection, object>;

/** Where a seat's reaction shows: at its sender, on the side of them the table is. `stand` is their frame on the round's podium, while they stand there. */
export function reactionPlace(layout: TableLayout, dir: FlyDirection, stage: TableStage, watching: boolean, stand?: Rect): ReactionPlace {
  const { scale, anchors, topRow, handWindow, handZone } = layout;
  const leftX = anchors.left.x + sideIn(layout);
  const reach = pileHalf(scale) + Spacing.xxs;
  const most = Math.min(REACTION.size * pastPhone(scale), REACTION.ofCloth * (anchors.top.x - topHalf(scale) - leftX));
  // Level with the face, or over the widest pile where that comes this far, and there no taller than leaves a line of the top seat's its place.
  const beside = leftX + most < anchors.pile.x - layout.frame.fieldRoomW / 2 - PILE_TILT_OUT * scale;
  const top = phrasePlace(layout, "top", "play", false).room;
  const { lineHeight, padY } = phraseSet(scale);
  const size = beside ? most : Math.min(most, anchors.pile.y - reach - top.y - lineHeight - 2 * padY - Spacing.xxs);
  if (stage === "board") {
    const { room } = phrasePlace(layout, dir, stage, watching);
    const fits = Math.min(size, room.h - REACTION.name);
    return { x: room.x + (room.w - fits) / 2, y: room.y + (room.h - REACTION.name - fits) / 2, size: fits, named: "under", from: FROM.bottom };
  }
  if (stand) {
    const u = keyScale(scale);
    const fits = Math.min(size, REACTION.ofStand * stand.w);
    return { x: stand.x + stand.w - OFF_SHOULDER.x * u - fits / 2, y: stand.y + OFF_SHOULDER.y * u - fits / 2, size: fits, named: null, from: FROM.bottom };
  }
  const level = beside ? anchors.left.y - size / 2 : Math.min(anchors.left.y - size / 2, anchors.pile.y - reach - size);
  // The right seat's stands under the table's sentence, and is smaller where that leaves it less over the pile.
  const said = layout.sentence.y + layout.sentence.h + 1;
  const rightSize = beside ? size : Math.min(size, anchors.pile.y - reach - said);
  const at = {
    bottom: { x: handWindow.x, y: Math.max(handZone.y - size, anchors.pile.y + reach) },
    top: { x: anchors.top.x - topHalf(scale) - size, y: topRow.y + topRow.h + Spacing.xxs },
    left: { x: leftX, y: level },
    right: { x: anchors.right.x - sideIn(layout) - rightSize, y: Math.max(level, said) },
  }[dir];
  return { ...at, size: dir === "right" ? rightSize : size, named: dir === "bottom" && watching ? "beside" : null, from: FROM[dir] };
}
