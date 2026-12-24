// The sprite sheet both particle layers draw from, and where each live particle lands on it. One
// white sprite per shape, tinted per particle, so nothing is blurred per frame.
//
// JSX-free, runtime imports relative — docs/agents/checks.md, "Node's TypeScript loader".
import { suitMarksPath } from "../cardFaceModel.ts";
import { alpha, P, SHAPES, STRIDE, SUITS, type Particles, type ParticleShape } from "./particles.ts";

/** A sprite's own radius on the sheet: a spark's is half its width. */
const RADIUS: Record<ParticleShape, number> = { dot: 6, ember: 6, soft: 16, spark: 6, spades: 28, hearts: 28, clubs: 28, diamonds: 28 };
/** An ember's halo past its radius, in radii. */
export const HALO = 5;
/** A spark's longest line on the sheet, past its cap. */
export const SPARK_LEN = 128;

/** A suit piece's enamel from its lit top to its foot, in greys its colour is laid over. */
export const ENAMEL: readonly (readonly [at: number, grey: string])[] = [[0, "#FFFFFF"], [0.55, "#F4F4F4"], [0.8, "#D2D2D2"], [1, "#9C9C9C"]];

export interface Cell {
  shape: ParticleShape;
  r: number;
  /** The sprite's top-left on the sheet, and its centre — a spark's head — within it. */
  x: number;
  y: number;
  w: number;
  h: number;
  cx: number;
  cy: number;
  /** A suit's outline about the sheet's own origin. */
  path: string | null;
}

/** Indexed as `SHAPES`, in one row. */
export const CELLS: readonly Cell[] = (() => {
  let x = 0;
  return SHAPES.map((shape) => {
    const r = RADIUS[shape];
    const c = shape === "ember" ? r * (1 + HALO) : r + 1;
    const w = 2 * c + (shape === "spark" ? SPARK_LEN : 0);
    const suit = SUITS.find((s) => s === shape);
    const cell = { shape, r, x, y: 0, w, h: 2 * c, cx: c, cy: c, path: suit ? suitMarksPath(suit, [{ x: x + c, y: c, size: 2 * r, flipped: false }]) : null };
    x += w;
    return cell;
  });
})();

export const SHEET = {
  width: Math.max(...CELLS.map((c) => c.x + c.w)),
  height: Math.max(...CELLS.map((c) => c.h)),
};

/** One live particle's draw: `sprite` rect on the sheet, its RSXform, its tint and alpha 0–1. */
export const D = { x: 0, y: 1, w: 2, h: 3, scos: 4, ssin: 5, tx: 6, ty: 7, r: 8, g: 9, b: 10, a: 11 } as const;
export const DRAW_STRIDE = 12;

const SPARK = SHAPES.indexOf("spark");
const FIRST_SUIT = SHAPES.indexOf(SUITS[0]);

/** Writes each live particle's draw into `out`: a spark lies back along its flight, and a suit piece shrinks as it goes. */
export function layout(s: Particles, out: Float32Array): void {
  "worklet";
  const f = s.f;
  for (let i = 0; i < s.live; i++) {
    const o = i * STRIDE;
    const d = i * DRAW_STRIDE;
    const shape = f[o + P.shape];
    const cell = CELLS[shape];
    let scale = f[o + P.size] / cell.r;
    let angle = f[o + P.turn];
    let w = cell.w;
    if (shape === SPARK) {
      scale /= 2;
      const vx = f[o + P.vx];
      const vy = f[o + P.vy];
      angle = Math.atan2(-vy, -vx);
      w = Math.min(cell.w, cell.cx + (Math.hypot(vx, vy) * 0.035) / scale + cell.r);
    } else if (shape >= FIRST_SUIT) {
      scale *= 1 - Math.pow(Math.max(0, 1 - f[o + P.life] / f[o + P.max]), 3);
    }
    const scos = scale * Math.cos(angle);
    const ssin = scale * Math.sin(angle);
    out[d + D.x] = cell.x;
    out[d + D.y] = cell.y;
    out[d + D.w] = w;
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
