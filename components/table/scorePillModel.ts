// The score pill's geometry (#1265): the Lantern Table mockup's `renderScore`, in its own px at
// its 874 × 402 frame. `unit` is how many of the app's points one of those px is.
//
// JSX-free, runtime imports relative — docs/agents/checks.md, "Node's TypeScript loader".

import { drawnShortEdge, tableFontSize } from "../cardFaceModel.ts";
import { TOP_ROW_H, TOP_ROW_RADIUS } from "../seatLayout.ts";
import { MOCKUP_STAGE_H, mockupPx } from "./noticeModel.ts";
import { faceWordsWidth, type NoticeLocale, type Pricing } from "./noticeWidth.ts";
import { FontSize, Spacing, TABLE_FONT_SCALE_MAX, Tracking } from "../../lib/tokens.ts";
import { SEATS_MAX } from "../../shared/seats.ts";

/** The closed pill in points of the furniture, with its words and without: the widest any language needs (`tests/ui-rules/scorePillGeometry.test.ts`). */
export const REST_W = { full: 190, brief: 124 };
/** The closed pill's parts, in points of the furniture. */
export const PILL_FACE = { padL: 6, padR: 13, gap: Spacing.sm, chipH: 28, chipPadH: 8, chipRadius: 6, place: 14, total: 16, of: 13 };
/** Added to a grown pill, whose three words are each taken to a whole point: react-native-web measures them so. */
const MEASURE_ROUNDING = 1.5;
const OPEN_W = 236;
/** How far `roundOpen`'s back-out takes the panel past its width, as a share of its growth, and the air it keeps at that. */
const OPEN_OVERSHOOT = 0.1;
const OPEN_AIR = 6;
/** The open panel's foot, under its last row. */
const OPEN_FOOT = 5;
const OPEN_RADIUS = 12;
const BOARD_W = 440;
export const BOARD_H = 244;
const BOARD_RADIUS = 16;
const BOARD_DROP = 68;
const BOARD_ROW_SCALE = 1.2;

export const PILL_ROW = { x: 8, y: 25, step: 20, w: 220, h: 19 };
const BOARD_ROW = { x: 162, y: 44, step: 37 };
/** The widths the board's and the header's words must fit (`tests/tooling/matchBoardFit.test.ts`), in mockup px. */
export const BOARD_PX = {
  box: 150, ring: 40, between: 5, ratingSlot: 140, ratingAround: 5, ratingGap: 5,
  btnH: 40, actionsW: 264, btnPadH: 18, btnGap: 10, voteMarkGap: 6, btnBorder: 1,
};

/** The board's buttons: from the rows' left edge, the air under them the board's own bottom margin. */
export const BOARD_ACTIONS_AT = { x: BOARD_ROW.x, y: BOARD_H - BOARD_PX.btnH - 12 };

export const HEADER_PX = { between: 6, chevW: 7, tracking: FontSize.xs * Tracking.caps };
export const PILL_BORDER = 1;

export const PILL_HEADER = { x: 12, y: 7, boardX: 164, boardY: 18 };

export interface PillAnchor {
  /** The pill's right edge, which it opens leftward from. */
  right: number;
  top: number;
  restH: number;
  /** The pill's width at rest, in the mockup's px: the most it may need, or what its words do (`pillAround`). */
  restW: number;
  /** The furniture's scale, which the closed pill is drawn at. */
  scale: number;
  /** The felt's centre line, which the turn chip and the board are both centred on. */
  centreX: number;
  unit: number;
  /** The standings' rows, which the open panel is as tall as. */
  rows: number;
  /** The share of its size the open panel is drawn at: below 1 only where the seats beside it leave it less room (`pillFit`). */
  fit: number;
  /** The closed pill says the place and the points without their words. */
  brief: boolean;
}

/** How many points one of the mockup's px is, at the table's `scale`. */
export const pillUnit = (scale: number) => drawnShortEdge(scale) / MOCKUP_STAGE_H;

/** The pill at rest at the table's top right, sized for a full table's rows. `room` is what the top seat's name leaves it. */
export function pillAnchorFor(at: { right: number; top: number; centreX: number; room: number }, scale: number): PillAnchor {
  const unit = pillUnit(scale);
  const brief = at.room < REST_W.full * scale;
  return {
    right: at.right,
    top: at.top,
    restH: TOP_ROW_H * scale,
    restW: ((brief ? REST_W.brief : REST_W.full) * scale) / unit,
    scale,
    centreX: at.centreX,
    unit,
    rows: SEATS_MAX,
    fit: 1,
    brief,
  };
}

/** How wide the closed pill's words are drawn, in points: the place and the points, or the title where the viewer holds no seat. */
export type PillWords = Partial<Record<"place" | "total" | "title", number>>;

/** The closed pill's words priced before they are drawn, at the furniture's `scale` under this OS font scale; a string where the viewer holds no seat, its title. */
export function pricedWords(
  scale: number,
  locale: NoticeLocale,
  says: { place: string; total: number; of: string } | string,
  osFontScale = 1,
  pricing: Pricing = "linear"
): PillWords {
  const grown = Math.min(osFontScale, TABLE_FONT_SCALE_MAX);
  const width = (face: "regular" | "bold", size: number, words: string, tabular = false) =>
    faceWordsWidth(face, { size: tableFontSize(size, scale) * grown, tracking: 0, upper: false, tabular }, locale, words, pricing);
  if (typeof says === "string") return { title: width("bold", PILL_FACE.of, says) };
  return {
    place: width("bold", PILL_FACE.place, says.place),
    total: width("bold", PILL_FACE.total, String(says.total), true) + width("regular", PILL_FACE.of, says.of, true),
  };
}

/** The pill at rest around its words. */
export function pillAround(pill: PillAnchor, drawn: PillWords): PillAnchor {
  const words = Object.values(drawn).map(Math.ceil);
  if (words.length === 0) return pill;
  const { padL, padR, gap, chipPadH } = PILL_FACE;
  const around = drawn.title === undefined ? padL + padR + 2 * chipPadH + gap * (words.length - 1) : 2 * padR;
  const need = around * pill.scale + words.reduce((a, b) => a + b, 2 * PILL_BORDER);
  return { ...pill, restW: (need + MEASURE_ROUNDING) / pill.unit };
}

const openHeight = (rows: number) => {
  "worklet";
  return PILL_ROW.y + rows * PILL_ROW.step + OPEN_FOOT;
};

/** The open panel's `fit` in the room it has from `left`, the top seat's medal, to its own right edge, and from its top to `foot`, with `rows` rows. */
export function pillFit(pill: PillAnchor, left: number, foot: number, rows: number): number {
  const across = (pill.right - left) / pill.unit - OPEN_AIR + OPEN_OVERSHOOT * pill.restW;
  return Math.min(1, across / ((1 + OPEN_OVERSHOOT) * OPEN_W), (foot - pill.top) / pill.unit / openHeight(rows));
}

/** G2: a vote's top edge, under the pill at rest. */
const VOTE_BELOW_PILL = 7;

export function voteTop(anchor: PillAnchor, scale: number): number {
  return anchor.top + anchor.restH + mockupPx(VOTE_BELOW_PILL, scale);
}

export interface PillBox {
  x: number;
  y: number;
  w: number;
  h: number;
  radius: number;
}

function lerp(a: number, b: number, k: number): number {
  "worklet";
  return a + (b - a) * k;
}

function clamp01(v: number): number {
  "worklet";
  return Math.max(0, Math.min(1, v));
}

/** `open` may overshoot 1 on its back-out, which only its width follows: a seat stands right under it; `board` takes over from the open panel once past 0. Until then the pill's right edge and top hold. */
export function scorePillBox(open: number, board: number, a: PillAnchor): PillBox {
  "worklet";
  const u = a.unit;
  const openW = OPEN_W * a.fit;
  const openH = openHeight(a.rows) * a.fit;
  if (board > 0) {
    return {
      x: lerp(a.right - openW * u, a.centreX - (BOARD_W / 2) * u, board),
      y: lerp(a.top, a.top + BOARD_DROP * u, board),
      w: lerp(openW, BOARD_W, board) * u,
      h: lerp(openH, BOARD_H, board) * u,
      radius: lerp(OPEN_RADIUS, BOARD_RADIUS, board) * u,
    };
  }
  const w = lerp(a.restW, openW, open) * u;
  return {
    x: a.right - w,
    y: a.top,
    w,
    h: lerp(a.restH, openH * u, clamp01(open)),
    radius: lerp(TOP_ROW_RADIUS * a.scale, OPEN_RADIUS * u, clamp01(open)),
  };
}

/** What a press lands on: the drawn box, grown to `minTarget` tall around the pill at rest. */
export function scorePillHitBox(open: number, board: number, a: PillAnchor, minTarget: number): PillBox {
  "worklet";
  const box = scorePillBox(open, board, a);
  const restMid = a.top + a.restH / 2;
  const y = Math.min(box.y, restMid - minTarget / 2);
  return {
    x: box.x,
    y,
    w: Math.max(box.w, minTarget),
    h: Math.max(box.y + box.h, restMid + minTarget / 2) - y,
    radius: box.radius,
  };
}

export function scorePillFades(open: number, board: number): { chip: number; panel: number } {
  "worklet";
  if (board > 0) return { chip: 0, panel: 1 };
  return { chip: 1 - clamp01(open * 3), panel: clamp01((open - 0.3) / 0.5) };
}

/** A single round's pill, which has no closed face: in view only as it opens. */
export function scorePillOpened(open: number, board: number): number {
  "worklet";
  return 1 - scorePillFades(open, board).chip;
}

/** The opaque floor under the plate's contents: in step with the panel, so the winner box never shows through it, and whole once the board stands. */
export function scorePillFloor(open: number, board: number): number {
  "worklet";
  return Math.max(scorePillFades(open, board).panel, board);
}

/** The top-left corner and scale of the row at `pos`, best first, inside the box. */
export function scorePillRow(pos: number, board: number, unit: number, fit: number): { x: number; y: number; scale: number } {
  "worklet";
  return {
    x: lerp(PILL_ROW.x * fit, BOARD_ROW.x, board) * unit,
    y: lerp((PILL_ROW.y + pos * PILL_ROW.step) * fit, BOARD_ROW.y + pos * BOARD_ROW.step, board) * unit,
    scale: lerp(fit, BOARD_ROW_SCALE, board),
  };
}

/** The header's box: its rule and its race label end as far inside the rows' right edge as it starts inside their left. `w` is in the header's own, unscaled px. */
export function scorePillHeader(board: number, unit: number, fit: number): { x: number; y: number; scale: number; w: number } {
  "worklet";
  const row = scorePillRow(0, board, 1, fit);
  const x = lerp(PILL_HEADER.x * fit, PILL_HEADER.boardX, board);
  const scale = lerp(fit, 1, board);
  const right = row.x + PILL_ROW.w * row.scale - (x - row.x);
  return {
    x: x * unit,
    y: lerp(PILL_HEADER.y * fit, PILL_HEADER.boardY, board) * unit,
    scale,
    w: ((right - x) / scale) * unit,
  };
}

export const PILL_SHADOW = { rest: { offsetY: 4, blur: 10 }, lifted: { offsetY: 18, blur: 36 }, spread: -8, alpha: 0.85 };

/** How far the lifted shadow has faded in over the resting one. */
export function scorePillLift(open: number, board: number): number {
  "worklet";
  return Math.max(clamp01(open), board);
}
