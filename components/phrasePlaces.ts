// Where a seat's phrase stands on the table: the room its bubble keeps to, and the corner of it the
// bubble hugs. Clear of everything `tableRects` names, a chosen card's whole lift included.
//
// JSX-free, runtime imports relative — docs/agents/checks.md, "Node's TypeScript loader".

import { tableFontSize } from "./cardFaceModel.ts";
import { fanRoom, seatLabelRise } from "./fanGeometry.ts";
import type { Align } from "./flexAlign.ts";
import { drawnDisc, SEAT_NAME_LINE, seatNameRise, type FlyDirection } from "./seatLayout.ts";
import type { Rect, TableLayout, TableStage } from "./tableLayout.ts";
import { markAt, noticeBox, seatBadgeH } from "./table/noticeModel.ts";
import { scorePillBox } from "./table/scorePillModel.ts";
import { Spacing } from "../lib/tokens.ts";

export interface PhrasePlace {
  room: Rect;
  across: Align;
  down: Align;
  /** Whether the bubble has to say whose it is, its seat's name not standing beside it. */
  named: boolean;
}

const PHRASE_FS = 11.5;
const LINE = 1.2;
/** Half the top seat's pass mark in the widest language, at scale 1. */
const PASS_MARK_HALF_W = 30;
/** How far the hand's tilted end cards reach past its window, at scale 1. */
const HAND_TILT_OUT = 5;

/** The bubble's type and padding. */
export function phraseSet(scale: number): { fontSize: number; lineHeight: number; padX: number; padY: number } {
  const fontSize = tableFontSize(PHRASE_FS, scale);
  return { fontSize, lineHeight: fontSize * LINE, padX: Spacing.slim, padY: Spacing.xs };
}

const BOARD_ORDER: readonly FlyDirection[] = ["bottom", "left", "top", "right"];

export function phrasePlace(layout: TableLayout, dir: FlyDirection, stage: TableStage, watching: boolean): PhrasePlace {
  const { scale, window, frame, anchors, handWindow, rail } = layout;
  const gap = Spacing.xs;

  if (stage === "board") {
    const board = scorePillBox(0, 1, layout.pill);
    const x = rail.foot.x + rail.foot.w + gap;
    const y = board.y + board.h + gap;
    const column = (window.width - frame.rightPad - gap - x) / BOARD_ORDER.length;
    return { room: { x: x + BOARD_ORDER.indexOf(dir) * column, y, w: column, h: window.height - frame.bottomPad - y }, across: "center", down: "center", named: true };
  }

  const passedH = noticeBox("passed", scale).height ?? 0;

  if (dir === "top") {
    const mark = markAt("top", scale);
    const right = anchors.top.x + mark.x - PASS_MARK_HALF_W * scale - gap;
    const x = frame.tableLeft + frame.pad;
    const y = layout.chipsBottom - frame.pad + gap;
    // Level with the pass mark, or higher where the left seat's name, lifted by its badge, would meet the bubble.
    const nameTop = anchors.left.y - drawnDisc(scale) / 2 - seatNameRise("left", scale, seatBadgeH("reconnecting", scale), seatLabelRise("left", scale)) - SEAT_NAME_LINE * scale;
    const foot = Math.min(2 * (anchors.top.y + mark.y + passedH / 2) - y, nameTop);
    return { room: { x, y, w: right - x, h: foot - y }, across: "flex-end", down: "center", named: true };
  }

  const edges = { left: frame.leftPad + gap, right: window.width - frame.rightPad - gap };
  const clear = HAND_TILT_OUT * scale + Spacing.xxs;
  const handEdge = { left: handWindow.x - clear, right: handWindow.x + handWindow.w + clear };
  const { passa, gioca } = layout.buttons;
  // A large screen's rail knob reaches above the keys.
  const foot = Math.min(passa.y, rail.foot.y) - gap;

  if (dir === "bottom") {
    if (stage === "result") {
      return { room: { x: handEdge.right, y: gioca.y, w: edges.right - handEdge.right, h: window.height - frame.bottomPad - gioca.y }, across: "flex-end", down: "center", named: watching };
    }
    const onLeft = passa.x < anchors.pile.x;
    const [x0, x1] = onLeft ? [edges.left, handEdge.left] : [handEdge.right, edges.right];
    return { room: { x: x0, y: layout.result.y, w: x1 - x0, h: foot - layout.result.y }, across: onLeft ? "flex-start" : "flex-end", down: "flex-end", named: watching };
  }

  const { sideH, sideReach } = fanRoom(scale);
  const markFoot = anchors[dir].y + markAt("side", scale).y + passedH;
  const y = Math.max(anchors[dir].y + sideH / 2, markFoot) + (stage === "result" ? Spacing.xxs : gap);
  const left = dir === "left";
  // The result's row crosses under the seats with one line's room above it, and by then the pile beside that line is gone.
  if (stage === "result") {
    const [x0, x1] = left ? [edges.left, anchors.pile.x] : [anchors.pile.x, edges.right];
    return { room: { x: x0, y, w: x1 - x0, h: foot - y }, across: left ? "flex-start" : "flex-end", down: "flex-start", named: false };
  }
  const [x0, x1] = left
    ? [edges.left, Math.min(anchors.left.x + sideReach, handEdge.left)]
    : [Math.max(anchors.right.x - sideReach, handEdge.right), edges.right];
  return { room: { x: x0, y, w: x1 - x0, h: foot - y }, across: left ? "flex-end" : "flex-start", down: "flex-start", named: false };
}
