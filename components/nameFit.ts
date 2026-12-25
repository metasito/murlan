// Words that keep to one line: set smaller first, and cut only below the least size. The web shrinks no text of its own accord.
// JSX-free, runtime imports relative — docs/agents/checks.md, "Node's TypeScript loader".
import { FontSize } from "../lib/tokens.ts";

/** The sizes there are for what is read. */
const STEPS = Object.values(FontSize).filter((step) => step >= FontSize.sm).sort((a, b) => b - a);
/** What a sum of shares may be off. */
const NEARLY = 0.01;

/** The largest of the sizes there are that is no more than `size`. */
export const stepDown = (size: number): number => STEPS.find((step) => step <= size + NEARLY) ?? FontSize.sm;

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

/** A letter's share of its size in the wide face a key speaks in, and how full words breaking only between them leave two lines. */
export const KEY_LETTER = 0.6;
const KEY_WORDS = { letter: KEY_LETTER, full: 0.82 };

/** The size of a key's words in `room`: on one line, or over two where that would set them smaller than what is read. */
export function keyStep(words: string, room: number, full: number): number {
  const line = stepDown(fitSize(words.length, room, { letter: KEY_WORDS.letter, least: 0, full }));
  if (line >= FontSize.md || !words.includes(" ")) return Math.max(FontSize.sm, line);
  const longest = Math.max(...words.split(" ").map((word) => word.length));
  return Math.max(FontSize.sm, stepDown(Math.min(FontSize.lg, room / (longest * KEY_WORDS.letter), (2 * KEY_WORDS.full * room) / (words.length * KEY_WORDS.letter))));
}
