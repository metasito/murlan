// The score pill's geometry, in px of a table 402 tall. `unit` is how many of the app's points one of those px is.
//
// JSX-free, runtime imports relative — docs/agents/checks.md, "Node's TypeScript loader".

import { drawnShortEdge, tableFontSize } from "../cardFaceModel.ts";
import { LEAST } from "../nameFit.ts";
import { topRowH, TOP_ROW_RADIUS } from "../seatLayout.ts";
import { MOCKUP_STAGE_H } from "./noticeModel.ts";
import { parted } from "./roundPodiumModel.ts";
import { faceWordsWidth, type NoticeLocale, type Pricing } from "./noticeWidth.ts";
import { Spacing, TABLE_FONT_SCALE_MAX } from "../../lib/tokens.ts";
import { SEATS_MAX } from "../../shared/seats.ts";
import { clamp01, mix } from "../../lib/timeline/easing.ts";

/** The closed pill in points of the furniture, with its words and without: the widest any language needs (`tests/ui-rules/scorePillGeometry.test.ts`). */
export const REST_W = { full: 216, brief: 146 };
/** The closed pill's parts, in points of the furniture. */
export const PILL_FACE = { padL: 6, padR: 13, gap: Spacing.sm, chipH: 32, chipPadH: 9, chipRadius: 7, place: 16, total: 21, of: 14 };
/** Added to a grown pill, whose three words are each taken to a whole point: react-native-web measures them so. */
const MEASURE_ROUNDING = 1.5;
/** The bare table the closed pill leaves before the top seat when it says its words in full, in points of the furniture. */
const FULL_AIR = 44;
/** The open panel at its narrowest. */
export const OPEN_W = 190;
/** How far past its width the panel springs as it opens, as a share of its growth, and the air it keeps at that. */
const OPEN_OVERSHOOT = 0.03;
const OPEN_AIR = 2;
/** The open panel's foot, under its last row. */
const OPEN_FOOT = 5;
const OPEN_RADIUS = 12;

export const PILL_ROW = { x: 5, y: 23, step: 26, h: 25 };
/** What stands in a row, in the panel's points; a partner's figure stands `tuck` behind the first. */
export const PILL_ROW_SET = { padL: 6, padR: 6, between: 5, toName: 8, place: 9, figure: 17, tuck: 9, gain: 18, total: 22, small: 13, text: 14.5, points: 15 };

/** What a row takes beside the name of one player, or of a team of `figures`: its points paid stand in a column only while some are. */
const besideName = (figures: number, gains: boolean) => {
  const { padL, padR, between, toName, place, figure, tuck, gain, total } = PILL_ROW_SET;
  return 2 * PILL_ROW.x + padL + padR + 2 * between + toName + place + total + figure + (figures - 1) * (figure - tuck) + (gains ? between + gain : 0);
};
/** The room a row of a panel `openW` wide leaves its name. */
export const rowNameRoom = (figures: number, gains: boolean, openW = OPEN_W) => openW - besideName(figures, gains);
/** The least share of its size a name is set at before it is cut. */
const NAME_LEAST = 0.8;
/** A row's name in the panel's points: whole at `size` where it fits, else smaller, down to where it is cut. */
export function rowNameSize(need: number, room: number): number {
  return PILL_ROW_SET.text * Math.max(NAME_LEAST, Math.min(1, room / need));
}
/** The most a name in two lines is set at, which a row is tall enough for. */
const NAME_IN_TWO = 11;
/** What a row's name is drawn at in points, `u` of them for one of the panel's: on one line, or in two of half the row each where it would be cut. */
export function rowNameSet(name: string, room: number, u: number, locale: NoticeLocale, osFontScale = 1, least = LEAST): { lines: readonly string[]; fontSize: number; lineHeight?: number } {
  const need = (said: string) => rowNameNeed(said, locale, osFontScale);
  const fontSize = tableFontSize(rowNameSize(need(name), room), u, least);
  if ((need(name) * fontSize) / PILL_ROW_SET.text <= (room + WHOLE) * u) return { lines: [name], fontSize };
  const lines = parted(name, 2);
  const grown = Math.min(osFontScale, TABLE_FONT_SCALE_MAX);
  const filling = (said: number) => (PILL_ROW_SET.text * grown * room) / said;
  const size = Math.min(NAME_IN_TWO, filling(Math.max(...lines.map(need))));
  // Whichever way it is drawn larger: one line has the row's whole height.
  if (filling(need(name)) >= size) return { lines: [name], fontSize: tableFontSize(filling(need(name)), u) / grown };
  return { lines, fontSize: tableFontSize(size, u) / grown, lineHeight: (PILL_ROW.h * u) / 2 / grown };
}
/** What a name's priced width may be off. */
const WHOLE = 0.5;
/** The header over the rows: from their left edge inward, and as far in from their right. */
export const PILL_HEADER = { x: 12, y: 6, between: 6, chevW: 7 };
export const PILL_BORDER = 1;

export interface PillAnchor {
  /** The pill's left edge at rest, and the open panel's, which clears the left seat's hat. */
  left: number;
  openLeft: number;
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
  /** The open panel's width, in the mockup's px. */
  openW: number;
  /** The share of its size the open panel is drawn at: below 1 only where the seats beside it leave it less room (`pillFit`). */
  fit: number;
  /** The closed pill says the place and the points without their words. */
  brief: boolean;
}

/** How many points one of the mockup's px is, at the table's `scale`. */
export const pillUnit = (scale: number) => drawnShortEdge(scale) / MOCKUP_STAGE_H;

/** The pill at rest beside the menu key, sized for a full table's rows. `room` is what stands between it and the top seat. */
export function pillAnchorFor(at: { left: number; openLeft: number; top: number; centreX: number; room: number }, scale: number): PillAnchor {
  const unit = pillUnit(scale);
  const brief = at.room < (REST_W.full + FULL_AIR) * scale;
  return {
    left: at.left,
    openLeft: at.openLeft,
    top: at.top,
    restH: topRowH(scale),
    restW: ((brief ? REST_W.brief : REST_W.full) * scale) / unit,
    scale,
    centreX: at.centreX,
    unit,
    rows: SEATS_MAX,
    openW: OPEN_W,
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
  says: { place: string | null; total: number; of: string } | string,
  osFontScale = 1,
  pricing: Pricing = "linear"
): PillWords {
  const grown = Math.min(osFontScale, TABLE_FONT_SCALE_MAX);
  const width = (face: "regular" | "bold", size: number, words: string, tabular = false) =>
    faceWordsWidth(face, { size: tableFontSize(size, scale) * grown, tracking: 0, upper: false, tabular }, locale, words, pricing);
  if (typeof says === "string") return { title: width("bold", PILL_FACE.of, says) };
  return {
    ...(says.place !== null && { place: width("bold", PILL_FACE.place, says.place) }),
    total: width("bold", PILL_FACE.total, String(says.total), true) + width("regular", PILL_FACE.of, says.of, true),
  };
}

/** The words said now, each as wide as it was `drawn` where it has been, else as `priced`. */
export function measuredWords(priced: PillWords, drawn: PillWords): PillWords {
  return Object.fromEntries(Object.entries(priced).map(([word, w]) => [word, drawn[word as keyof PillWords] ?? w]));
}

/** The pill at rest around its words. */
export function pillAround(pill: PillAnchor, drawn: PillWords): PillAnchor {
  const words = Object.values(drawn).map(Math.ceil);
  if (words.length === 0) return pill;
  const { padL, padR, gap, chipPadH } = PILL_FACE;
  const around = drawn.place === undefined ? 2 * padR : padL + padR + 2 * chipPadH + gap * (words.length - 1);
  const need = around * pill.scale + words.reduce((a, b) => a + b, 2 * PILL_BORDER);
  return { ...pill, restW: (need + MEASURE_ROUNDING) / pill.unit };
}

const openHeight = (rows: number) => {
  "worklet";
  return PILL_ROW.y + rows * PILL_ROW.step + OPEN_FOOT;
};

/** The most the open panel may be wide at its full size, its spring past that included, from its own left edge to `right`. */
const across = (pill: PillAnchor, right: number) => ((right - pill.openLeft) / pill.unit - OPEN_AIR + OPEN_OVERSHOOT * pill.restW) / (1 + OPEN_OVERSHOOT);

/** The open panel's `fit` in the room it has from its own left edge to `right`, the top seat and its hand, and from its top to `foot`, with `rows` rows. */
export function pillFit(pill: PillAnchor, right: number, foot: number, rows: number): number {
  return Math.min(1, across(pill, right) / OPEN_W, (foot - pill.top) / pill.unit / openHeight(rows));
}

/** The panel grown until the longest of its names stands whole, as far as its room goes. `need` is that name's width in the panel's points. */
export function pillOpen(pill: PillAnchor, right: number, need: { name: number; figures: number; gains: boolean }): PillAnchor {
  return { ...pill, openW: Math.max(OPEN_W, Math.min(besideName(need.figures, need.gains) + need.name, across(pill, right) / pill.fit)) };
}

/** A row's name in the panel's points, at the size it is set at whole. */
export function rowNameNeed(name: string, locale: NoticeLocale, osFontScale = 1): number {
  return faceWordsWidth("bold", { size: PILL_ROW_SET.text * Math.min(osFontScale, TABLE_FONT_SCALE_MAX), tracking: 0, upper: false }, locale, name, "snapped");
}

export interface PillBox {
  x: number;
  y: number;
  w: number;
  h: number;
  radius: number;
}

/** `open` may overshoot 1 on its back-out, which only the panel's width follows, and not far: a seat stands on either side of it. */
export function scorePillBox(open: number, a: PillAnchor): PillBox {
  "worklet";
  const u = a.unit;
  const k = clamp01(open);
  const w = mix(a.restW, a.openW * a.fit, Math.min(open, 1 + OPEN_OVERSHOOT)) * u;
  return {
    x: mix(a.left, a.openLeft, k),
    y: a.top,
    w,
    h: mix(a.restH, openHeight(a.rows) * a.fit * u, k),
    radius: mix(TOP_ROW_RADIUS * a.scale, OPEN_RADIUS * u, k),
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
