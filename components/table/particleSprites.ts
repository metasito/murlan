// The one picture both particle layers draw from (scripts/art/table/pieces.py), and where each live particle lands on it.
//
// JSX-free, runtime imports relative — docs/agents/checks.md, "Node's TypeScript loader".
import { alpha, FIRST_SUIT, P, SHAPES, STRIDE, SUITS, type Particles, type ParticleShape } from "./particles.ts";

/** The faces a piece turns through on its upright axis, half a turn of them, side by side in enamel and then in gold. */
export const FACES = 8;
const CELL = 96;

export interface Cell {
  shape: ParticleShape;
  /** The sprite's own radius on the sheet. */
  r: number;
  /** Its top-left on the sheet, its size, and its centre within it. */
  x: number;
  y: number;
  w: number;
  h: number;
  cx: number;
  cy: number;
  /** How many stand side by side from there. */
  across: number;
}

/** The row under the pieces: what takes a colour of its own, `SHAPES` before the suits side by side. */
export const TINTED = { x: 0, y: SUITS.length * CELL, w: FIRST_SUIT * CELL, h: CELL };

/** Indexed as `SHAPES`. */
export const CELLS: readonly Cell[] = SHAPES.map((shape, i) => {
  if (i < FIRST_SUIT) return { shape, r: 46, x: i * CELL, y: TINTED.y, w: CELL, h: CELL, cx: CELL / 2, cy: CELL / 2, across: 1 };
  return { shape, r: 42, x: 0, y: (i - FIRST_SUIT) * CELL, w: CELL, h: CELL, cx: CELL / 2, cy: CELL / 2, across: 2 * FACES };
});

export const SHEET = { width: 2 * FACES * CELL, height: (SUITS.length + 1) * CELL };

/** One live particle's draw: `sprite` rect on the sheet, its RSXform, its tint and alpha 0–1. */
export const D = { x: 0, y: 1, w: 2, h: 3, scos: 4, ssin: 5, tx: 6, ty: 7, r: 8, g: 9, b: 10, a: 11 } as const;
export const DRAW_STRIDE = 12;

/** How many views of each stand ready in the app: what the fullest play throws and what is left of the one before it. Over that the oldest go (`keepNewest`). */
export const POOLS = { dust: 16, grains: 20, pieces: 28 } as const;

/** Writes each live particle's draw into `out`: a suit piece shrinks as it goes. */
export function layout(s: Particles, out: Float32Array): void {
  "worklet";
  const f = s.f;
  for (let i = 0; i < s.live; i++) {
    const o = i * STRIDE;
    const d = i * DRAW_STRIDE;
    const shape = f[o + P.shape];
    const cell = CELLS[shape];
    let scale = f[o + P.size] / cell.r;
    const angle = f[o + P.turn];
    let x = cell.x;
    if (shape >= FIRST_SUIT) {
      const gone = Math.max(0, 1 - f[o + P.life] / f[o + P.max]);
      scale *= 1 - Math.pow(gone, 3);
      const turns = f[o + P.turn] / Math.PI + (f[o + P.tumble] * gone * f[o + P.max]) / Math.PI;
      x += cell.w * ((Math.floor((turns - Math.floor(turns)) * FACES) % FACES) + FACES * f[o + P.gold]);
    }
    const scos = scale * Math.cos(angle);
    const ssin = scale * Math.sin(angle);
    out[d + D.x] = x;
    out[d + D.y] = cell.y;
    out[d + D.w] = cell.w;
    out[d + D.h] = cell.h;
    out[d + D.scos] = scos;
    out[d + D.ssin] = ssin;
    out[d + D.tx] = f[o + P.x] - (scos * cell.cx - ssin * cell.cy);
    out[d + D.ty] = f[o + P.y] - (ssin * cell.cx + scos * cell.cy);
    out[d + D.r] = f[o + P.r];
    out[d + D.g] = f[o + P.gr];
    out[d + D.b] = f[o + P.b];
    out[d + D.a] = alpha(f, o);
  }
}
