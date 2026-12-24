// Where a seat's phrase stands on the table: the room its bubble keeps to, and the corner of it the
// bubble hugs. Clear of everything `tableRects` names, a chosen card's whole lift included.
//
// JSX-free, runtime imports relative — docs/agents/checks.md, "Node's TypeScript loader".

import { CARD_H, FIELD_SCALE, tableFontSize } from "./cardFaceModel.ts";
import { drawnFanBounds } from "./fanGeometry.ts";
import type { Align } from "./flexAlign.ts";
import { SEAT_LINE, type FlyDirection } from "./seatLayout.ts";
import type { Rect, TableLayout, TableStage } from "./tableLayout.ts";
import { Spacing, TABLE_FONT_SCALE_MAX } from "../lib/tokens.ts";

export interface PhrasePlace {
  room: Rect;
  across: Align;
  down: Align;
  /** Whether the bubble has to say whose it is, its seat's name not standing beside it. */
  named: boolean;
}

const PHRASE_FS = 11.5;
const LINE = 1.2;
/** How far a side seat's figure, its hat the widest, reaches inboard of its medal's middle, in shares of the medal. */
const FIGURE_IN = 0.76;
/** How far a tilted card of the pile reaches over the pile's own height, at scale 1. */
const PILE_TILT_OUT = 4;
/** How far the hand's tilted end cards reach past its window, at scale 1. */
const HAND_TILT_OUT = 5;

/** The bubble's type and padding. */
export function phraseSet(scale: number): { fontSize: number; lineHeight: number; padX: number; padY: number } {
  const fontSize = tableFontSize(PHRASE_FS, scale);
  return { fontSize, lineHeight: fontSize * LINE, padX: Spacing.slim, padY: Spacing.xs };
}

/** The room two lines at the largest text take between a seat's marks and a key, its air included. */
export function phraseRoomH(scale: number): number {
  const { lineHeight, padY } = phraseSet(scale);
  return 2 * (lineHeight * TABLE_FONT_SCALE_MAX + padY) + Spacing.xxs + Spacing.xs;
}

const BOARD_ORDER: readonly FlyDirection[] = ["bottom", "left", "top", "right"];

export function phrasePlace(layout: TableLayout, dir: FlyDirection, stage: TableStage, watching: boolean): PhrasePlace {
  const { scale, window, frame, anchors, handWindow, seats, furniture: u } = layout;
  const gap = Spacing.xs;

  if (stage === "board") {
    const board = layout.matchBoard.box;
    const x = frame.leftPad + gap;
    const y = board.y + board.h + gap;
    const column = (window.width - frame.rightPad - gap - x) / BOARD_ORDER.length;
    return { room: { x: x + BOARD_ORDER.indexOf(dir) * column, y, w: column, h: window.height - frame.bottomPad - y }, across: "center", down: "center", named: true };
  }

  // The cloth over the pile, on either side of the top seat's hand: the top seat's phrase in its upper row, a side seat's in the one under it.
  const { sideReach, topW } = drawnFanBounds(scale);
  const seatIn = Math.max(sideReach, FIGURE_IN * seats.left.w) + gap;
  const handHalf = topW / 2 + gap;
  const over = { y: layout.topRow.y + layout.topRow.h + gap, foot: (stage === "result" ? layout.result.y : anchors.pile.y - CARD_H(scale * FIELD_SCALE) / 2 - PILE_TILT_OUT * scale) - gap };
  const rowH = (over.foot - over.y - gap) / 2;
  const left = dir === "left";
  if (dir !== "bottom") {
    const [x0, x1] = dir === "right" ? [anchors.top.x + handHalf, anchors.right.x - seatIn] : [anchors.left.x + seatIn, anchors.top.x - handHalf];
    const top = dir === "top";
    const under = dir === "right" ? layout.sentence.y + layout.sentence.h + gap : over.y;
    const y = top ? over.y : Math.max(over.foot - rowH, under);
    return { room: { x: x0, y, w: x1 - x0, h: top ? rowH : over.foot - y }, across: left ? "flex-start" : "flex-end", down: top ? "flex-start" : "flex-end", named: false };
  }

  const edges = { left: frame.leftPad + gap, right: window.width - frame.rightPad - gap };
  const clear = HAND_TILT_OUT * scale + Spacing.xxs;
  const handEdge = { left: handWindow.x - clear, right: handWindow.x + handWindow.w + clear };
  const { passa, gioca } = layout.buttons;
  const foot = passa.y - gap;

  if (stage === "result") {
    const y = Math.max(gioca.y, layout.result.y + layout.result.h + gap);
    return { room: { x: handEdge.right, y, w: edges.right - handEdge.right, h: window.height - gap - y }, across: "flex-end", down: "center", named: watching };
  }
  const onLeft = passa.x < anchors.pile.x;
  const [x0, x1] = onLeft ? [edges.left, handEdge.left] : [handEdge.right, edges.right];
  const y = anchors.left.y + (SEAT_LINE.side.mark + SEAT_LINE.markH / 2) * u + Spacing.xxs;
  return { room: { x: x0, y, w: x1 - x0, h: foot - y }, across: onLeft ? "flex-start" : "flex-end", down: "flex-end", named: watching };
}
