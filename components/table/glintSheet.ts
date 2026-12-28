// The one sheet of light on a hand's cards: what each card's corner and its upper edge mirror of a lamp to its left and to its right (scripts/bake-card-art.mjs).
//
// JSX-free, runtime imports relative — docs/agents/checks.md, "Node's TypeScript loader".
import type { Rect } from "../tableLayout.ts";
import { BAKED, CARD_H, CARD_W, cardRadius, INDEX_SUIT_SIZE, INDEX_SUIT_Y, INDEX_W } from "../cardFaceModel.ts";

const RANKS = ["2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K", "A"];
/** The cards with a lit corner, in the sheet's order. A joker's small letters would mirror only specks: it has the edge alone. */
export const GLINT_CARDS = ["spades", "hearts", "diamonds", "clubs"].flatMap((suit) => RANKS.map((rank) => `${rank}_${suit}`));
export type GlintSide = "left" | "right";

const tall = (BAKED.glint * CARD_H(1)) / CARD_W(1);
const top = Math.round(0.03 * tall);
/** Where a card's corner and its edge lie on it, in pixels of a card `BAKED.glint` wide. */
export const GLINT_AT = {
  corner: { x: 0, y: top, w: Math.round(INDEX_W * BAKED.glint), h: Math.round((INDEX_SUIT_Y + INDEX_SUIT_SIZE / 2 + 0.015) * tall) - top },
  edge: { x: 0, y: 0, w: BAKED.glint, h: Math.ceil(cardRadius(BAKED.glint)) },
} as const satisfies Record<string, Rect>;
const ACROSS = 18;
/** Clear between two cells, so that none shows its neighbour where it is drawn smaller. */
const GAP = 2;
const step = { x: GLINT_AT.corner.w + GAP, y: GLINT_AT.corner.h + GAP };
const down = Math.ceil((2 * GLINT_CARDS.length) / ACROSS) * step.y;
export const GLINT_SHEET = { w: ACROSS * step.x, h: down + GLINT_AT.edge.h };

/** Where on the sheet a card's lit corner stands, and the edge that is every card's. */
export function cornerCell(card: string, side: GlintSide): Rect | null {
  const nth = GLINT_CARDS.indexOf(card);
  if (nth < 0) return null;
  const i = 2 * nth + (side === "left" ? 0 : 1);
  return { ...GLINT_AT.corner, x: (i % ACROSS) * step.x, y: Math.floor(i / ACROSS) * step.y };
}
export const edgeCell = (side: GlintSide): Rect => ({ ...GLINT_AT.edge, x: side === "left" ? 0 : BAKED.glint + GAP, y: down });
