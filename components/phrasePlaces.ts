// Where a seat's phrase stands on the table: the room its bubble keeps to, and the corner of it the
// bubble hugs. Clear of everything `tableRects` names, a chosen card's whole lift included.
//
// JSX-free, runtime imports relative — docs/agents/checks.md, "Node's TypeScript loader".

import { tableFontSize } from "./cardFaceModel.ts";
import { drawnFanBounds } from "./fanGeometry.ts";
import type { Align } from "./flexAlign.ts";
import { SEAT_LINE, type FlyDirection } from "./seatLayout.ts";
import type { Rect, TableLayout, TableStage } from "./tableLayout.ts";
import { scorePillBox } from "./table/scorePillModel.ts";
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
/** How far a side seat's hat reaches over its middle, in shares of its medal. */
const HAT_RISE = 48 / 64;
/** How much of the room over a side seat's hand the top seat's phrase has. */
const OVER_FAN = 26;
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
    const board = scorePillBox(0, 1, layout.pill);
    const x = frame.leftPad + gap;
    const y = board.y + board.h + gap;
    const column = (window.width - frame.rightPad - gap - x) / BOARD_ORDER.length;
    return { room: { x: x + BOARD_ORDER.indexOf(dir) * column, y, w: column, h: window.height - frame.bottomPad - y }, across: "center", down: "center", named: true };
  }

  const { sideH, sideReach, topW } = drawnFanBounds(scale);

  const handsTop = anchors.left.y - sideH / 2 - gap;
  if (dir === "top") {
    const x = anchors.left.x + sideReach - OVER_FAN * u + gap;
    const y = layout.bar.y + layout.bar.h + gap;
    return { room: { x, y, w: anchors.top.x - topW / 2 - gap - x, h: handsTop - y }, across: "flex-end", down: "flex-start", named: false };
  }

  const edges = { left: frame.leftPad + gap, right: window.width - frame.rightPad - gap };
  const clear = HAND_TILT_OUT * scale + Spacing.xxs;
  const handEdge = { left: handWindow.x - clear, right: handWindow.x + handWindow.w + clear };
  const { passa, gioca } = layout.buttons;
  const foot = passa.y - gap;

  if (dir === "bottom") {
    if (stage === "result") {
      return { room: { x: handEdge.right, y: gioca.y, w: edges.right - handEdge.right, h: window.height - frame.bottomPad - gioca.y }, across: "flex-end", down: "center", named: watching };
    }
    const onLeft = passa.x < anchors.pile.x;
    const [x0, x1] = onLeft ? [edges.left, handEdge.left] : [handEdge.right, edges.right];
    const y = anchors.left.y + (SEAT_LINE.side.mark + SEAT_LINE.markH / 2) * u + Spacing.xxs;
    return { room: { x: x0, y, w: x1 - x0, h: foot - y }, across: onLeft ? "flex-start" : "flex-end", down: "flex-end", named: watching };
  }

  const left = dir === "left";
  // By the result the pile is gone and its place is free; the vote takes the corner a phrase in play has over its seat.
  if (stage === "result") {
    const y = Math.max(layout.midBand.y, handsTop) + gap;
    const inner = anchors.pile.x - anchors.left.x - sideReach - 2 * gap;
    return { room: { x: left ? anchors.pile.x - gap - inner : anchors.pile.x + gap, y, w: inner, h: layout.result.y - y }, across: left ? "flex-start" : "flex-end", down: "center", named: false };
  }
  const hat = anchors[dir].y - HAT_RISE * seats[dir].h;
  const y = layout.corners.menu.y + layout.corners.menu.h + gap;
  const [x0, x1] = left ? [edges.left, anchors.left.x + sideReach - OVER_FAN * u] : [anchors.right.x - sideReach + OVER_FAN * u, edges.right];
  return { room: { x: x0, y, w: x1 - x0, h: Math.min(hat, handsTop) - gap - y }, across: left ? "flex-start" : "flex-end", down: "flex-end", named: false };
}
