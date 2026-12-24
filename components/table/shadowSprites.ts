// The felt's card shadows and glow as pre-blurred sprites: which sprite a card draws, how it is drawn, and where it
// lies on its sheet. A sprite is blurred once, when a card first needs it; a card moving draws it again, unblurred.
//
// JSX-free, runtime imports relative — docs/agents/checks.md, "Node's TypeScript loader".

import type { Outline } from "./cardShadows.ts";

/** A rounded box blurred once: `w` × `h` points with corner `k`, keyed by those three. */
export interface Sprite { key: string; w: number; h: number; k: number }

/** A card's sprite and its draw: scaled `scale` and turned `t` radians about its centre, which lands on `x`, `y`. */
export interface Placed { sprite: Sprite; scale: number; t: number; x: number; y: number }

// Heights step 5 %, so a sprite drawn scaled to a card's exact height blurs at most 2.5 % off its sigma.
const SIZE_STEP = Math.log(1.05);
// A width is its height's share in these steps: a 512th of the height off at rest, a 64th for a flight, which flips or scales on every frame.
const WIDTHS = 256;
const FLYING_WIDTHS = 32;
const CORNERS = 256;
const FLYING_CORNERS = 32;

export function placeSprite(o: Outline, flying: boolean): Placed {
  "worklet";
  const h = 2 * o.b;
  const size = Math.round(Math.log(h) / SIZE_STEP);
  const hb = Math.exp(size * SIZE_STEP);
  const n = flying ? FLYING_WIDTHS : WIDTHS;
  const wide = Math.max(1, Math.round(((2 * o.a) / h) * n));
  const corners = flying ? FLYING_CORNERS : CORNERS;
  const round = Math.round((o.k / h) * corners);
  return { sprite: { key: `${size}:${wide}/${n}:${round}/${corners}`, w: (wide / n) * hb, h: hb, k: (round / corners) * hb }, scale: h / hb, t: o.t, x: o.x, y: o.y };
}

/** Points round a sprite's box that its blur reaches: Skia's kernel stops at three sigma, the point more covers a pixel's rounding. */
export function spriteReach(sigma: number): number {
  "worklet";
  return 3 * sigma + 1;
}

// Fewer pixels a sigma and the bake, scaled up, falls off wider than the blur drawn in place: at 2.5 a 9 pt glow
// at 1x read 0.11 brighter 7 pt out on WebGL. At 10 it matches the screen-pixel bake.
const SIGMA_PX = 10;

/** Pixels a point a sprite blurred at `sigma` points is baked at, never past the screen's own. */
export function spriteDensity(sigma: number, dpr: number): number {
  "worklet";
  return Math.min(dpr, SIGMA_PX / sigma);
}

/** A sprite's cell on its sheet in pixels, at `density` pixels a point. */
export interface Cell { x: number; y: number; w: number; h: number; density: number }

/** A sheet filled row by row: `x` the open row's next free column, `y` its top, `row` its height so far. */
export interface Shelf { x: number; y: number; row: number }
export const EMPTY_SHELF: Shelf = { x: 0, y: 0, row: 0 };

// Cells keep a pixel apart, so a linear sample at a cell's edge reads its own clear margin, never a neighbour.
const GAP = 1;

export interface CellSize { key: string; w: number; h: number; density: number }

/** The cell a sprite of `sigma` blur takes at `density`. */
export function cellSize(key: string, sprite: Sprite, sigma: number, density: number): CellSize {
  "worklet";
  const reach = spriteReach(sigma);
  return { key, w: Math.ceil((sprite.w + 2 * reach) * density), h: Math.ceil((sprite.h + 2 * reach) * density), density };
}

/** Each of `sizes` a cell after `shelf` on a `width` × `height` sheet; null where they do not all fit. */
export function pack(sizes: readonly CellSize[], shelf: Shelf, width: number, height: number): { cells: Record<string, Cell>; shelf: Shelf } | null {
  "worklet";
  const cells: Record<string, Cell> = {};
  let { x, y, row } = shelf;
  for (const size of sizes) {
    if (cells[size.key]) continue;
    if (size.w > width) return null;
    if (x + size.w > width) {
      y += row + GAP;
      x = 0;
      row = 0;
    }
    if (y + size.h > height) return null;
    cells[size.key] = { x, y, w: size.w, h: size.h, density: size.density };
    x += size.w + GAP;
    row = Math.max(row, size.h);
  }
  return { cells, shelf: { x, y, row } };
}
