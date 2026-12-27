// Words that keep to one line: set smaller first, and cut only below the least size. The web shrinks no text of its own accord.
// JSX-free, runtime imports relative — docs/agents/checks.md, "Node's TypeScript loader".
import { FontSize, TEXT_FIT_MIN_SCALE } from "../lib/tokens.ts";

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

/** A letter's share of its size in the wide face a key speaks in, and how full words breaking only between them leave two lines. */
export const KEY_LETTER = 0.6;
const KEY_WORDS = { letter: KEY_LETTER, full: 0.82 };

/** The longest word in `words`, in letters: the one a line may never split. */
export const longestWord = (words: string): number => Math.max(...words.split(/\s+/).filter(Boolean).map((word) => [...word].length), 1);

/** The size of `words` in a `room` of two lines: `full`, or smaller before a word is split or a third line begun. */
export function twoLineStep(words: string, room: number, full: number): number {
  const wordFits = room / (longestWord(words) * KEY_WORDS.letter);
  const step = stepDown(Math.min(full, wordFits, (2 * KEY_WORDS.full * room) / (words.length * KEY_WORDS.letter)));
  return Math.min(step, Math.max(wordFits, FontSize.xs * TEXT_FIT_MIN_SCALE));
}

/**
 * The size of a key's words in `room`: on one line, or over two where that would set them smaller
 * than what is read. Below what is read the size keeps giving until the longest word fits whole —
 * a floor at `sm` would leave sq's "Vazhdo" split over two lines in a narrow key.
 */
export function keyStep(words: string, room: number, full: number): number {
  const wordFits = room / (longestWord(words) * KEY_WORDS.letter);
  const least = Math.min(FontSize.sm, Math.max(wordFits, FontSize.xs * TEXT_FIT_MIN_SCALE));
  const line = stepDown(fitSize(words.length, room, { letter: KEY_WORDS.letter, least: 0, full }));
  const stepped =
    line >= FontSize.md || !words.includes(" ")
      ? Math.max(least, line)
      : Math.max(least, twoLineStep(words, room, FontSize.lg));
  // `stepDown` rests at `xs`; where even that splits the longest word, the exact fit (to the floor) wins.
  return Math.min(stepped, Math.max(least, wordFits));
}

/** A letter's share of its size over a whole line of a key's face, which `KEY_LETTER` holds a single word to. */
const KEY_LINE_LETTER = 0.5;

/** `keyStep` for words with a picture before them: on one line for as long as they are read there. */
export function picturedStep(words: string, room: number, full: number): number {
  const line = stepDown(Math.min(full, room / (words.length * KEY_LINE_LETTER)));
  return line >= FontSize.sm ? line : keyStep(words, room, full);
}

/** The size of a table key's one-line words in `room`: `full` while they fit, smaller rather than split or cut, to the shrink floor. */
export const keyLabelSize = (words: string, room: number, full: number): number =>
  fitSize([...words].length, room, { letter: KEY_LETTER, least: full * TEXT_FIT_MIN_SCALE, full });
