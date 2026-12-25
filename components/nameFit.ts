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
