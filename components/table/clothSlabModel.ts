// What the table says over its cloth, in points of the furniture: a slab in the cloth's middle.
//
// JSX-free, runtime imports relative — docs/agents/checks.md, "Node's TypeScript loader".

import { IconSize } from "../../lib/tokens.ts";
import { tableFontSize } from "../cardFaceModel.ts";
import { KEY_LETTER, longestWord } from "../nameFit.ts";

export const CLOTH_SLAB = { w: 300, corner: 14, side: 14, over: 9, apart: 9, text: 16, line: 20, note: 12, noteLine: 15 } as const;

/** A slab in a single row, and the key at its end: together no higher than `TableLayout.underPile`. */
export const LOW_SLAB = { over: 4, key: 28, keySide: 14, keyCorner: 10, keyText: 15 } as const;

/** The exchange's slab: how far its top lies under the top of the card on it, and what stands under that card. */
export const EXCHANGE_SLAB = { under: 8, foot: 4 + CLOTH_SLAB.line + CLOTH_SLAB.noteLine + CLOTH_SLAB.over, figure: 50, name: 14, medal: 22 } as const;

/** A single line in the place of the table's sentence. */
export const LINE_SLAB = { side: 10, apart: 6, text: 14, line: 16, corner: 12 } as const;

/** Whether a line `w` wide holds each of its words whole: a replay with its moves open leaves less. */
export const lineHolds = (text: string, w: number, u: number): boolean =>
  longestWord(text) * KEY_LETTER * tableFontSize(LINE_SLAB.text, u) <= w - (2 * LINE_SLAB.side + LINE_SLAB.apart) * u - tableFontSize(IconSize.s, u);
