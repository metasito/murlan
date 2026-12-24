// The score pill's geometry, in px of a table 402 tall. `unit` is how many of the app's points one of those px is.
//
// JSX-free, runtime imports relative — docs/agents/checks.md, "Node's TypeScript loader".

import { drawnShortEdge, tableFontSize } from "../cardFaceModel.ts";
import { TOP_ROW_H, TOP_ROW_RADIUS } from "../seatLayout.ts";
import { MOCKUP_STAGE_H, mockupPx } from "./noticeModel.ts";
import { faceWordsWidth, type NoticeLocale, type Pricing } from "./noticeWidth.ts";
import { Spacing, TABLE_FONT_SCALE_MAX } from "../../lib/tokens.ts";
import { SEATS_MAX } from "../../shared/seats.ts";

/** The closed pill in points of the furniture, with its words and without: the widest any language needs (`tests/ui-rules/scorePillGeometry.test.ts`). */
export const REST_W = { full: 190, brief: 124 };
/** The closed pill's parts, in points of the furniture. */
export const PILL_FACE = { padL: 6, padR: 13, gap: Spacing.sm, chipH: 28, chipPadH: 8, chipRadius: 6, place: 14, total: 16, of: 13 };
/** Added to a grown pill, whose three words are each taken to a whole point: react-native-web measures them so. */
const MEASURE_ROUNDING = 1.5;
const OPEN_W = 180;
/** How far past its width the panel springs as it opens, as a share of its growth, and the air it keeps at that. */
const OPEN_OVERSHOOT = 0.03;
const OPEN_AIR = 2;
/** The open panel's foot, under its last row. */
const OPEN_FOOT = 5;
const OPEN_RADIUS = 12;

export const PILL_ROW = { x: 5, y: 23, step: 26, w: 170, h: 25 };
/** What stands in a row, in the panel's points; a partner's figure stands `tuck` behind the first. */
export const PILL_ROW_SET = { padL: 7, padR: 8, between: 5, place: 9, figure: 17, tuck: 9, gain: 18, total: 20, small: 12, text: 13, points: 14 };

/** The room a row leaves the name of one player, or of a team of `figures`. */
export function rowNameRoom(figures: number): number {
  const { padL, padR, between, place, figure, tuck, gain, total } = PILL_ROW_SET;
  return PILL_ROW.w - padL - padR - 4 * between - place - gain - total - figure - (figures - 1) * (figure - tuck);
}
/** The header over the rows: from their left edge inward, and as far in from their right. */
export const PILL_HEADER = { x: 12, y: 6, w: OPEN_W - 24, between: 6, chevW: 7 };
export const PILL_BORDER = 1;

export interface PillAnchor {
  /** The pill's right edge at rest, and the open panel's, which clears the right seat's hat. */
  right: number;
  openRight: number;
  top: number;
  restH: number;
  /** The pill's width at rest, in the mockup's px: the most it may need, or what its words do (`pillAround`). */
  restW: number;
  /** The furniture's scale, which the closed pill is drawn at. */
  scale: number;
  /** The felt's centre line, which tells one window from the next. */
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
export function pillAnchorFor(at: { right: number; openRight: number; top: number; centreX: number; room: number }, scale: number): PillAnchor {
  const unit = pillUnit(scale);
  const brief = at.room < REST_W.full * scale;
  return {
    right: at.right,
    openRight: at.openRight,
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

/** The open panel's `fit` in the room it has from `left`, the top seat and its hand, to its own right edge, and from its top to `foot`, with `rows` rows. */
export function pillFit(pill: PillAnchor, left: number, foot: number, rows: number): number {
  const across = (pill.openRight - left) / pill.unit - OPEN_AIR + OPEN_OVERSHOOT * pill.restW;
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

/** `open` may overshoot 1 on its back-out, which only the panel's width follows, and not far: a seat stands on either side of it. */
export function scorePillBox(open: number, a: PillAnchor): PillBox {
  "worklet";
  const u = a.unit;
  const k = clamp01(open);
  const w = lerp(a.restW, OPEN_W * a.fit, Math.min(open, 1 + OPEN_OVERSHOOT)) * u;
  return {
    x: lerp(a.right, a.openRight, k) - w,
    y: a.top,
    w,
    h: lerp(a.restH, openHeight(a.rows) * a.fit * u, k),
    radius: lerp(TOP_ROW_RADIUS * a.scale, OPEN_RADIUS * u, k),
  };
}

/** What a press lands on: the drawn box, grown to `minTarget` tall around the pill at rest. */
export function scorePillHitBox(open: number, a: PillAnchor, minTarget: number): PillBox {
  "worklet";
  const box = scorePillBox(open, a);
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

export function scorePillFades(open: number): { chip: number; panel: number } {
  "worklet";
  return { chip: 1 - clamp01(open * 3), panel: clamp01((open - 0.3) / 0.5) };
}

/** The top-left corner of the row at `pos`, best first, inside the box, drawn at `fit`. */
export function scorePillRow(pos: number, unit: number, fit: number): { x: number; y: number } {
  "worklet";
  return { x: PILL_ROW.x * fit * unit, y: (PILL_ROW.y + pos * PILL_ROW.step) * fit * unit };
}

export const PILL_SHADOW = { rest: { offsetY: 4, blur: 10 }, lifted: { offsetY: 18, blur: 36 }, spread: -8, alpha: 0.85 };
