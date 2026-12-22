// The score pill's geometry (#1265): the Lantern Table mockup's `renderScore`, in its own px at
// its 874 × 402 frame. `unit` is how many of the app's points one of those px is.
//
// JSX-free, runtime imports relative — docs/agents/checks.md, "Node's TypeScript loader".

import { drawnShortEdge, tableFontSize } from "../cardFaceModel.ts";
import { CHIP_H } from "../seatLayout.ts";
import type { TableFrame } from "../tableFrame.ts";
import { MOCKUP_STAGE_H, mockupPx } from "./noticeModel.ts";
import { faceWordsWidth, type NoticeLocale, type Pricing } from "./noticeWidth.ts";
import { FontSize, TABLE_FONT_SCALE_MAX, Tracking } from "../../lib/tokens.ts";
import { SEATS_MAX } from "../../shared/seats.ts";
import type { TranslationKey } from "../../shared/i18n.ts";

const REST_W = 124;
/** The most the row's two glyphs shrink before the pill grows for them: what the approved `rest` picture draws (ADR-0022). */
const GLYPH_GIVE = 2.5;
/** Added to a grown pill, whose three words are each taken to a whole point: react-native-web measures them so. */
const MEASURE_ROUNDING = 1.5;
const OPEN_W = 236;
/** How far `roundOpen`'s back-out takes the panel past its width, as a share of its growth, and the air it keeps at that. */
const OPEN_OVERSHOOT = 0.1;
const OPEN_AIR = 6;
/** The open panel's foot, under its last row. */
const OPEN_FOOT = 6;
const OPEN_RADIUS = 12;
const BOARD_W = 440;
export const BOARD_H = 252;
const BOARD_RADIUS = 16;
const BOARD_DROP = 58.6;
const BOARD_ROW_SCALE = 1.2;

export const PILL_ROW = { x: 8, y: 26, step: 24, w: 220, h: 22 };
const BOARD_ROW = { x: 162, y: 46, step: 38 };
/** The widths the board's and the header's words must fit (`tests/tooling/matchBoardFit.test.ts`), in mockup px. */
export const BOARD_PX = {
  box: 150, ring: 40, between: 5, ratingSlot: 140, ratingAround: 5, ratingGap: 5,
  btnH: 40, actionsW: 264, btnPadH: 18, btnGap: 10, voteMarkGap: 6, btnBorder: 1,
};

/** The board's buttons: from the rows' left edge, the air under them the board's own bottom margin. */
export const BOARD_ACTIONS_AT = { x: BOARD_ROW.x, y: BOARD_H - BOARD_PX.btnH - 12 };

export const HEADER_PX = { between: 6, chevW: 7 };
export const CHIP_PX = { padH: 10, icon: 11, tracking: FontSize.xs * Tracking.caps, badgePadH: 4 };
export const PILL_BORDER = 1;

export const PILL_HEADER = { x: 12, y: 8, boardX: 164, boardY: 18 };

export interface PillAnchor {
  /** The pill's right edge, which it opens leftward from. */
  right: number;
  top: number;
  restH: number;
  /** The pill's width at rest, in the mockup's px: its own, or more around longer words (`pillAround`). */
  restW: number;
  /** The felt's centre line, which the turn chip and the board are both centred on. */
  centreX: number;
  unit: number;
  /** The standings' rows, which the open panel is as tall as. */
  rows: number;
  /** The share of its size the open panel is drawn at: below 1 only where the turn chip leaves it less room (`pillFit`). */
  fit: number;
}

/** How many points one of the mockup's px is, at the table's `scale`. */
export const pillUnit = (scale: number) => drawnShortEdge(scale) / MOCKUP_STAGE_H;

/** The pill at rest in the chip row's right end, on the felt's centre line, sized for a full table's rows. */
export function pillAnchorFor(frame: TableFrame, windowWidth: number, scale: number): PillAnchor {
  return {
    right: windowWidth - frame.tableRight - frame.pad,
    top: frame.tableTop,
    restH: CHIP_H(scale),
    restW: REST_W,
    centreX: (frame.tableLeft + windowWidth - frame.tableRight) / 2,
    unit: pillUnit(scale),
    rows: SEATS_MAX,
    fit: 1,
  };
}

/** How wide the closed pill's words are drawn, in points: a score's three, or the title where the viewer holds no seat. */
export type PillWords = Partial<Record<"you" | "total" | "place" | "title", number>>;

/** The closed pill's words priced before they are drawn, in a table of `unit` under this OS font scale; `score` is null where the viewer holds no seat. */
export function pricedWords(
  unit: number,
  locale: NoticeLocale,
  t: (key: TranslationKey) => string,
  score: { total: number; target: number; place: string } | null,
  osFontScale = 1,
  pricing: Pricing = "linear"
): PillWords {
  const grown = Math.min(osFontScale, TABLE_FONT_SCALE_MAX);
  const width = (face: "regular" | "bold", size: number, words: string, tracking = 0) =>
    faceWordsWidth(face, { size: tableFontSize(size, unit) * grown, tracking: tracking * unit * grown, upper: false }, locale, words, pricing);
  if (score === null) return { title: width("regular", FontSize.xs, t("scorePill.standings"), CHIP_PX.tracking) };
  return {
    you: width("regular", FontSize.xs, t("scorePill.you"), CHIP_PX.tracking),
    total: width("bold", FontSize.sm, String(score.total)) + width("regular", FontSize.xs, `/${score.target}`),
    place: width("bold", FontSize.xs, score.place) + 2 * CHIP_PX.badgePadH * unit,
  };
}

/** The pill at rest around its words: the mockup's width until they need more. */
export function pillAround(pill: PillAnchor, drawn: PillWords): PillAnchor {
  const words = Object.values(drawn).map(Math.round);
  const { padH, icon } = CHIP_PX;
  const { between, chevW } = HEADER_PX;
  const rules = drawn.title === undefined ? 1 : 0;
  const fixed = 2 * padH + icon + chevW + between * (words.length + rules + 1);
  const need = fixed + words.reduce((a, b) => a + b, rules + 2 * PILL_BORDER) / pill.unit;
  return need > REST_W + GLYPH_GIVE ? { ...pill, restW: need + MEASURE_ROUNDING / pill.unit } : pill;
}

/** The open panel's `fit` beside this turn chip: a tablet's and an iPhone SE's is narrower than the mockup's. */
export function pillFit(pill: PillAnchor, turn: { left: number; w: number }): number {
  const room = (pill.right - turn.left - turn.w) / pill.unit - OPEN_AIR + OPEN_OVERSHOOT * pill.restW;
  return Math.min(1, room / ((1 + OPEN_OVERSHOOT) * OPEN_W));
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

/** `open` may overshoot 1 on its back-out; `board` takes over from the open panel once past 0. Until then the pill's right edge and top hold. */
export function scorePillBox(open: number, board: number, a: PillAnchor): PillBox {
  "worklet";
  const u = a.unit;
  const openW = OPEN_W * a.fit;
  const openH = (PILL_ROW.y + a.rows * PILL_ROW.step + OPEN_FOOT) * a.fit;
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
    h: lerp(a.restH, openH * u, open),
    radius: lerp(a.restH / 2, OPEN_RADIUS * u, clamp01(open)),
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

/** Where `scorePillTop` gives way to `scorePillFoot` down the plate. */
export const PILL_PLATE_STOPS = [0, 0.6, 1] as const;

/** How far the lifted shadow has faded in over the resting one. */
export function scorePillLift(open: number, board: number): number {
  "worklet";
  return Math.max(clamp01(open), board);
}
