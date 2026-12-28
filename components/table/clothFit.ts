// How large a sentence is set on the cloth, from the words themselves: the web shrinks no text of its own accord, and a player's name may be thirty letters.
//
// JSX-free, runtime imports relative — docs/agents/checks.md, "Node's TypeScript loader".

import { TEXT_METRICS } from "./textMetrics.generated.ts";

/** A word on the cloth, in points of the furniture. */
export const WORD_FS = 25;
/** The least a sentence is set before it takes a second line. */
const LEAST = 13;
/** What a hinting renderer may draw a line wider than its letters are. */
const HINT = 1.03;
/** A sign the face lacks, such as a suit, in shares of its size. */
const FALLBACK = 1.05;

const FACE = TEXT_METRICS.faces.title;
const ADVANCES: Readonly<Record<string, number>> = FACE.advances;

/** How wide `words` are in the cloth's face, as a share of their size. */
export const clothWidth = (words: string): number =>
  HINT * [...words].reduce((w, letter) => w + (ADVANCES[letter] === undefined ? FALLBACK : ADVANCES[letter] / FACE.upem), 0);

/** The size `words` fill a line `room` wide at, no larger than a word on the cloth; and two lines where one would set them too small to read. */
export function clothFit(words: string, room: number): { size: number; lines: 1 | 2 } {
  const size = Math.min(WORD_FS, room / clothWidth(words));
  return size < LEAST ? { size: LEAST, lines: 2 } : { size, lines: 1 };
}
