// How large what a seat says is drawn, and the height the corner over PASSA keeps for what the viewer says.
//
// JSX-free, runtime imports relative — docs/agents/checks.md, "Node's TypeScript loader".

import { FontSize, Spacing } from "../lib/tokens.ts";
import { actionBtnSize, keyScale } from "./seatLayout.ts";

/** `least` below a table of `under` furniture. */
const PHRASE_FS = { at: 14.5, least: 13, under: 0.95 };
const LINE = 1.15;

/** The bubble's type and padding, and its speaker's name. */
export function phraseSet(scale: number): { fontSize: number; lineHeight: number; padY: number; name: { fontSize: number; lineHeight: number } } {
  const u = keyScale(scale);
  const fontSize = u < PHRASE_FS.under ? PHRASE_FS.least : PHRASE_FS.at * u;
  return { fontSize, lineHeight: fontSize * LINE, padY: Spacing.xs, name: { fontSize: FontSize.xs, lineHeight: FontSize.xs * LINE } };
}

/** The least a reaction is drawn at the table. */
export const REACTION_LEAST = 40;
/** How much of PASSA, a share of its height, the viewer's own words may lap: the bare top of it, over its word. It takes no less of a tap for it. */
const LAPS_KEY = 0.2;
export const lapsKey = (scale: number) => LAPS_KEY * actionBtnSize(scale);
/** What the viewer's words keep off the marks over them, and off PASSA under them. */
export const OWN_WORDS_OFF = { over: Spacing.xxs / 2, under: Spacing.xxs };

/** The least height of the corner the viewer speaks in: two lines of a phrase, or a reaction. */
export function ownWordsH(scale: number): number {
  return Math.max(2 * phraseSet(scale).lineHeight, REACTION_LEAST);
}
