// Where the tray of reactions and phrases opens: one slab under its own key, which stays to close it, on the cloth
// between the pile and the right-hand player where it has room there, or else over that player. Its rows each hold
// two phrases and two reactions, the reactions at the side nearer the key.
//
// JSX-free, runtime imports relative — docs/agents/checks.md, "Node's TypeScript loader".
import { CARD_W, INDEX_W } from "./cardFaceModel.ts";
import { drawnFanBounds } from "./fanGeometry.ts";
import { fieldSlots } from "./flightPose.ts";
import { CLEAR, figureReach, pastPhone } from "./seatLayout.ts";
import { faceWordsWidth, type NoticeLocale } from "./table/noticeWidth.ts";
import { pileScale, type Rect, type TableLayout } from "./tableLayout.ts";
import { FontSize, Spacing, TOUCH_TARGET_MIN } from "../lib/tokens.ts";
import { translate } from "../shared/i18n.ts";
import { REACTIONS, type Phrase } from "../shared/reactions.ts";

/** In points on a phone. A key's plate leaves `apart` of the key to the next one's. */
export const TRAY = { key: TOUCH_TARGET_MIN, apart: Spacing.xs, picture: 38, across: 2 } as const;

export interface TrayPlace {
  box: Rect;
  /** It lies over the right-hand player: no room beside them. */
  covers: boolean;
  /** Where its key stands over it, from its left edge. */
  keyAt: number;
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

/** The widest pile the tray keeps clear of; a longer straight's end may go under it on a small phone. Where only that keeps it off a player, it keeps clear of a triple. */
export const TRAY_CLEARS = { most: 5, least: 3 } as const;
/** Largest first; the first that keeps clear of that pile is taken, or else the last. */
const SETS = [
  { size: FontSize.sm, broken: false, air: { pad: Spacing.sm, gap: Spacing.xs, words: Spacing.sm } },
  { size: FontSize.sm, broken: true, air: { pad: Spacing.sm, gap: Spacing.xs, words: Spacing.sm } },
  { size: FontSize.xs, broken: true, air: { pad: Spacing.xs, gap: Spacing.xxs, words: Spacing.slim } },
  { size: FontSize.xs, broken: true, air: { pad: Spacing.xxs, gap: Spacing.xxs, words: Spacing.xs } },
  { size: FontSize.xs, broken: true, air: { pad: Spacing.xxs, gap: Spacing.xxs / 2, words: Spacing.xxs } },
] as const;
/** On the cloth it may come smaller on a large table, before it goes over a player. */
const ON_CLOTH = [...SETS.map((set) => ({ ...set, of: 1 })), ...SETS.map((set) => ({ ...set, of: 0.85 }))];

export function trayPlace(layout: TableLayout, locale: NoticeLocale): TrayPlace {
  const { anchors, buttons, frame, scale, window } = layout;
  const large = pastPhone(scale);
  const key = layout.corners.reactions ?? layout.corners.menu;
  const right = Math.min(key.x + key.w, window.width - frame.rightPad);
  const cardW = (cards: number) => CARD_W(scale * pileScale(cards));
  const rightOf = (cards: number, from: "bottom" | "right") => {
    const { at, reach } = fieldSlots(cards, from, cardW(cards), 0, frame.fieldRoomW);
    return at + reach;
  };
  /** A play from the right lies nearer the tray: two cards fewer of it are kept clear. */
  const pileRight = (cards: number) => anchors.pile.x + Math.max(rightOf(cards, "bottom"), rightOf(cards - 2, "right")) + ASKEW * scale;
  const sized = ({ size, broken, air, of = 1 }: Pick<TrayPlace, "broken" | "air"> & { size: number; of?: number }) => {
    const k = Math.max(1, large * of);
    const column = (at: 0 | 1) => {
      const lines = PHRASE_ROWS.flatMap((row) => {
        const words = translate(locale, `reactionLayer.phrase.${row[at]}`);
        return broken ? inTwo(words).split("\n") : [words];
      });
      const longest = Math.max(...lines.map((line) => faceWordsWidth("regular", { size: size * k, tracking: 0, upper: false }, locale, line, "snapped")));
      return Math.max(TRAY.key * k, longest + 2 * air.words * k);
    };
    const columns: [number, number] = [column(0), column(1)];
    return { k, fontSize: size * k, broken, air, columns, w: columns[0] + columns[1] + (2 * TRAY.key + 3 * air.gap + 2 * air.pad) * k };
  };
  // The last card of the pile keeps its index.
  const cloth = Math.min(right, anchors.right.x - Math.max(drawnFanBounds(scale).sideReach, figureReach(scale, "right").half) - CLEAR.apart);
  const small = ON_CLOTH.map(sized);
  const opposite = anchors.top.x + figureReach(layout.stands.top, "top").half + CLEAR.apart;
  const clears = (cards: number) => small.find((s) => cloth - s.w >= Math.max(opposite, pileRight(cards) - cardW(cards) * (1 - INDEX_W)));
  const beside = clears(TRAY_CLEARS.most) ?? clears(TRAY_CLEARS.least);
  const under = SETS.map((set) => sized(set));
  const { w, ...set } = beside ?? under.find((s) => right - s.w >= pileRight(TRAY_CLEARS.most)) ?? under[under.length - 1];
  const to = beside ? cloth : right;
  const h = (ROWS * TRAY.key + 2 * set.air.pad) * set.k;
  const foot = Math.min(buttons.gioca.y, buttons.passa.y) - 1;
  return { box: { x: to - w, y: Math.min(key.y + key.h + Spacing.xxs, foot - h), w, h }, covers: !beside, keyAt: key.x + key.w / 2 - (to - w), ...set };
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
