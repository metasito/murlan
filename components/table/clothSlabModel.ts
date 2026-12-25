// What the table says over its cloth, in points of the furniture: a slab in the cloth's middle.
//
// JSX-free, runtime imports relative — docs/agents/checks.md, "Node's TypeScript loader".

export const CLOTH_SLAB = { w: 300, corner: 14, side: 14, over: 9, apart: 9, text: 16, line: 20, note: 12, noteLine: 15 } as const;

/** The exchange's slab: how far its top lies under the top of the card on it, and what stands under that card. */
export const EXCHANGE_SLAB = { under: 8, foot: 4 + CLOTH_SLAB.line + CLOTH_SLAB.noteLine + CLOTH_SLAB.over, figure: 50, name: 14, medal: 22 } as const;

/** A single line in the place of the table's sentence. */
export const LINE_SLAB = { side: 10, apart: 6, text: 14, line: 16, corner: 12 } as const;
