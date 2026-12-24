// Where the tray of reactions and phrases opens under its key: beside the pile and over the keys at the
// foot, on a window tall enough for it; across the table on one that is not.
//
// JSX-free, runtime imports relative — docs/agents/checks.md, "Node's TypeScript loader".
import { CARD_W, FIELD_SCALE } from "./cardFaceModel.ts";
import type { TableLayout } from "./tableLayout.ts";
import { Spacing, TOUCH_TARGET_MIN } from "../lib/tokens.ts";
import { PHRASES, REACTIONS } from "../shared/reactions.ts";

const PHRASES_ACROSS = 4;
const key = TOUCH_TARGET_MIN;
const gap = Spacing.sm;
const pad = Spacing.sm;

export const TRAY = { key, gap, pad, picture: 42, width: 320, across: 4 } as const;

export interface TrayPlace {
  /** Distances from the window's right and top edges. */
  right: number;
  top: number;
  /** At least; the words may need more. */
  width?: number;
  /** How many pictures stand in one row. */
  across?: number;
}

const span = (keys: number) => keys * key + (keys - 1) * gap + 2 * pad;
/** The tray's height with so many pictures in a row. */
export const trayTall = (across: number) => span(REACTIONS.length / across + PHRASES.length / PHRASES_ACROSS);

/** How far a card lying askew on the pile reaches over half its own width, at scale 1. */
const ASKEW = 4;

export function trayPlace(layout: TableLayout): Required<TrayPlace> {
  const { chipsBottom: top, frame, buttons, window, anchors, scale } = layout;
  const right = frame.tableRight;
  const foot = Math.min(buttons.gioca.y, buttons.passa.y) - Spacing.xs;
  if (top + trayTall(TRAY.across) > foot) return { right, top, width: span(REACTIONS.length), across: REACTIONS.length };
  const pileRight = anchors.pile.x + CARD_W(scale * FIELD_SCALE) / 2 + ASKEW * scale + gap;
  return { right, top, width: Math.min(TRAY.width, window.width - right - pileRight), across: TRAY.across };
}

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
