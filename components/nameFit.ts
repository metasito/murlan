// Words that keep to one line: set smaller first, and cut only below the least size. The web shrinks no text of its own accord.
// JSX-free, runtime imports relative — docs/agents/checks.md, "Node's TypeScript loader".
import { FontSize } from "../lib/tokens.ts";

const STEPS = Object.values(FontSize).sort((a, b) => b - a);
/** What a sum of shares may be off. */
const NEARLY = 0.01;

/** The largest of the sizes there are that is no more than `size`. */
export const stepDown = (size: number): number => STEPS.find((step) => step <= size + NEARLY) ?? FontSize.xs;

/** The size at which `letters` letters fill `room`, each `letter` of its size wide, held between the least and the full one. */
export const fitSize = (letters: number, room: number, { letter, least, full }: { letter: number; least: number; full: number }): number =>
  Math.max(least, Math.min(full, room / (Math.max(1, letters) * letter)));

/** A letter's share of its size, over a whole name. */
const LETTER = 0.56;
const LEAST = 12;

export const nameWidth = (name: string, size: number): number => name.length * LETTER * size;

export const nameFits = (name: string, room: number, least = LEAST): boolean => nameWidth(name, least) <= room;

export const nameFit = (name: string, room: number, size: number, least = LEAST): number => fitSize(name.length, room, { letter: LETTER, least, full: size });

/** `fitSize` and `nameFit` in the sizes there are. */
export const fitStep = (letters: number, room: number, fit: { letter: number; least: number; full: number }): number => stepDown(fitSize(letters, room, fit));
export const nameStep = (name: string, room: number, size: number, least = LEAST): number => stepDown(nameFit(name, room, size, least));

/** `nameStep` for text set `text` times as large, which is laid over what this gives as it is drawn: larger with it as far as the room goes. */
export const nameSet = (name: string, room: number, size: number, text: number): number => (text > 1 ? nameFit(name, room, size * text) / text : nameStep(name, room, size));

/** The letters of the wide face a key speaks in, the thin ones and the rest, in shares of their size, and how full words breaking only between them leave two lines. */
const KEY_WORDS = { thin: 0.34, letter: 0.62, full: 0.82 };
const THIN = /[ijlrtfI'’ .]/;
const keyWidth = (words: string): number => Array.from(words, (c): number => (THIN.test(c) ? KEY_WORDS.thin : KEY_WORDS.letter)).reduce((all, w) => all + w, 0);

/** The size of a key's words in `room`: on one line, or over two where that would set them smaller than what is read. */
export function keyStep(words: string, room: number, full: number): number {
  const line = stepDown(Math.min(full, room / keyWidth(words)));
  if (line >= FontSize.md || !words.includes(" ")) return Math.max(FontSize.sm, line);
  const longest = Math.max(...words.split(" ").map(keyWidth));
  return Math.max(FontSize.sm, stepDown(Math.min(FontSize.lg, room / longest, (2 * KEY_WORDS.full * room) / keyWidth(words))));
}
