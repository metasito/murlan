// Where the tray of reactions and phrases opens: one slab under its own key, which stays to close it. Its rows
// each hold two phrases and two reactions, the reactions at the side nearer the key.
//
// JSX-free, runtime imports relative — docs/agents/checks.md, "Node's TypeScript loader".
import { CARD_W, FIELD_SCALE } from "./cardFaceModel.ts";
import { fieldSlots } from "./flightPose.ts";
import { pastPhone } from "./seatLayout.ts";
import { faceWordsWidth, type NoticeLocale } from "./table/noticeWidth.ts";
import type { Rect, TableLayout } from "./tableLayout.ts";
import { FontSize, Spacing, TOUCH_TARGET_MIN } from "../lib/tokens.ts";
import { translate } from "../shared/i18n.ts";
import { REACTIONS, type Phrase } from "../shared/reactions.ts";

/** In points on a phone. A key's plate leaves `apart` of the key to the next one's. */
export const TRAY = { key: TOUCH_TARGET_MIN, apart: Spacing.xs, picture: 38, across: 2 } as const;

export interface TrayPlace {
  box: Rect;
  /** What everything in it is drawn at: larger on a tablet. */
  k: number;
  /** How wide the two columns of phrases are. */
  columns: [number, number];
  fontSize: number;
  /** Round everything in it, between its columns, and beside the words on a plate. */
  air: { pad: number; gap: number; words: number };
  /** Longer phrases stand in two lines. */
  broken: boolean;
}

export const inRows = <T,>(all: readonly T[], each: number): T[][] => Array.from({ length: Math.ceil(all.length / each) }, (_, i) => all.slice(i * each, (i + 1) * each));
const ROWS = inRows(REACTIONS, TRAY.across).length;
/** The phrases side by side: a greeting, manners, the play, the end. */
export const PHRASE_ROWS: readonly (readonly [Phrase, Phrase])[] = [["hello", "goodLuck"], ["wellPlayed", "thanks"], ["oneMoment", "letsPlay"], ["goodGame", "oneMore"]];

/** The widest pile the tray keeps clear of on every phone; a longer straight's end may go under it on a small one. */
export const TRAY_CLEARS = 5;
/** Largest first; the first that keeps clear of that pile is taken, or else the last. */
const SETS = [
  { size: FontSize.sm, broken: false, air: { pad: Spacing.sm, gap: Spacing.xs, words: Spacing.sm } },
  { size: FontSize.sm, broken: true, air: { pad: Spacing.sm, gap: Spacing.xs, words: Spacing.sm } },
  { size: FontSize.xs, broken: true, air: { pad: Spacing.xs, gap: Spacing.xxs, words: Spacing.slim } },
] as const;

export function trayPlace(layout: TableLayout, locale: NoticeLocale): TrayPlace {
  const { anchors, buttons, frame, scale, window } = layout;
  const k = pastPhone(scale);
  const key = layout.corners.reactions ?? layout.corners.menu;
  const right = Math.min(key.x + key.w, window.width - frame.rightPad);
  const fieldW = CARD_W(scale * FIELD_SCALE);
  const { slots } = fieldSlots(TRAY_CLEARS, "bottom", fieldW, 0, frame.fieldRoomW);
  const pileRight = anchors.pile.x + Math.max(...slots.map((at) => at.x)) + fieldW / 2 + ASKEW * scale;
  const sets = SETS.map(({ size, broken, air }) => {
    const column = (at: 0 | 1) => {
      const lines = PHRASE_ROWS.flatMap((row) => {
        const words = translate(locale, `reactionLayer.phrase.${row[at]}`);
        return broken ? inTwo(words).split("\n") : [words];
      });
      const longest = Math.max(...lines.map((line) => faceWordsWidth("regular", { size: size * k, tracking: 0, upper: false }, locale, line, "snapped")));
      return Math.max(TRAY.key * k, longest + 2 * air.words * k);
    };
    const columns: [number, number] = [column(0), column(1)];
    return { fontSize: size * k, broken, air, columns, w: columns[0] + columns[1] + (2 * TRAY.key + 3 * air.gap + 2 * air.pad) * k };
  });
  const { w, ...set } = sets.find((s) => right - s.w >= pileRight) ?? sets[sets.length - 1];
  const h = (ROWS * TRAY.key + 2 * set.air.pad) * k;
  const foot = Math.min(buttons.gioca.y, buttons.passa.y) - 1;
  return { box: { x: right - w, y: Math.min(key.y + key.h + Spacing.xxs, foot - h), w, h }, k, ...set };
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
