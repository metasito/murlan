// Where the tray of reactions and phrases opens: round its own key, which stays to close it. Two phrases
// stand beside the key, the rest under it, and the reactions lowest, nearest the thumb.
//
// JSX-free, runtime imports relative — docs/agents/checks.md, "Node's TypeScript loader".
import { CARD_W, FIELD_SCALE } from "./cardFaceModel.ts";
import { fieldSlots } from "./flightPose.ts";
import { faceWordsWidth, type NoticeLocale } from "./table/noticeWidth.ts";
import type { Rect, TableLayout } from "./tableLayout.ts";
import { FontSize, Spacing, TOUCH_TARGET_MIN } from "../lib/tokens.ts";
import { translate } from "../shared/i18n.ts";
import { PHRASES, REACTIONS } from "../shared/reactions.ts";

export const TRAY = { key: TOUCH_TARGET_MIN, picture: 42, gap: Spacing.xxs, pad: Spacing.xs, wordsPad: Spacing.xs, across: 4, phrases: 3, beside: 2 } as const;

export interface TrayPlace {
  /** The part beside the key, and the part under it, each at least this wide; both hang from their right edge. */
  beside: Rect;
  under: Rect;
  fontSize: number;
}

const span = (sizes: readonly number[]) => sizes.reduce((sum, size) => sum + size, 0) + (sizes.length - 1) * TRAY.gap + 2 * TRAY.pad;
const keys = (count: number) => Array.from({ length: count }, () => TRAY.key);
/** The phrases of the rows under the key, and the last ones, beside it. */
export const PHRASES_UNDER = PHRASES.slice(0, -TRAY.beside);
export const PHRASES_BESIDE = PHRASES.slice(-TRAY.beside);
export const inRows = <T,>(all: readonly T[], each: number): T[][] => Array.from({ length: Math.ceil(all.length / each) }, (_, i) => all.slice(i * each, (i + 1) * each));
const ROWS = Math.ceil(PHRASES_UNDER.length / TRAY.phrases) + Math.ceil(REACTIONS.length / TRAY.across);

/** The widest pile the tray keeps clear of on every phone; a longer straight's end may go under it on a small one. */
export const TRAY_CLEARS = 5;

export function trayPlace(layout: TableLayout, locale: NoticeLocale): TrayPlace {
  const { anchors, buttons, frame, scale, window } = layout;
  const key = layout.corners.reactions ?? layout.corners.menu;
  const right = Math.min(key.x + key.w, window.width - frame.rightPad);
  const rowW = (row: readonly (typeof PHRASES)[number][], size: number) =>
    span(row.map((phrase) => Math.max(TRAY.key, 2 * TRAY.wordsPad + Math.max(...inTwo(translate(locale, `reactionLayer.phrase.${phrase}`)).split("\n").map((line) => faceWordsWidth("regular", { size, tracking: 0, upper: false }, locale, line, "snapped"))))));
  const underW = (size: number) => Math.max(span(keys(TRAY.across)), ...inRows(PHRASES_UNDER, TRAY.phrases).map((row) => rowW(row, size)));
  const fieldW = CARD_W(scale * FIELD_SCALE);
  const { slots } = fieldSlots(TRAY_CLEARS, "bottom", fieldW, 0, frame.fieldRoomW);
  const pileRight = anchors.pile.x + Math.max(...slots.map((at) => at.x)) + fieldW / 2 + ASKEW * scale;
  const fontSize = right - underW(FontSize.sm) >= pileRight ? FontSize.sm : FontSize.xs;
  const w = underW(fontSize);
  const h = span(keys(ROWS));
  const foot = Math.min(buttons.gioca.y, buttons.passa.y) - 1;
  const besideH = span(keys(1));
  const besideW = rowW(PHRASES_BESIDE, fontSize);
  const besideY = Math.max(0, key.y + (key.h - besideH) / 2);
  return {
    beside: { x: key.x - Spacing.xs - besideW, y: besideY, w: besideW, h: besideH },
    under: { x: right - w, y: Math.min(Math.max(key.y + key.h, besideY + besideH) + Spacing.xxs, foot - h), w, h },
    fontSize,
  };
}
/** How far a card lying askew on the pile reaches over half its own width, at scale 1. */
const ASKEW = 4;

/** Words of more than one line's worth, broken at the space that leaves the shorter longest line. */
export function inTwo(words: string): string {
  if (words.length <= ONE_LINE) return words;
  const breaks = [...words].flatMap((letter, i) => (letter === " " ? [i] : []));
  if (breaks.length === 0) return words;
  const longest = (at: number) => Math.max(at, words.length - at - 1);
  const at = breaks.reduce((best, i) => (longest(i) < longest(best) ? i : best));
  return `${words.slice(0, at)}\n${words.slice(at + 1)}`;
}

const ONE_LINE = 8;
