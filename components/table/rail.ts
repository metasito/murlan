// The rail (#1252 § The rail): walnut with a brass line, the mockup's `RAIL`, `buildRail` and
// `lightRail`. The grain is drawn once per size by `paintRail` through whichever canvas bakes it —
// Skia's, or the web fallback's 2D one — so both bake the same rings from the same seed.
//
// JSX-free, runtime imports relative — docs/agents/checks.md, "Node's TypeScript loader".

export const RAIL = {
  wood: { w: 12, c: ["#3b4048", "#2c3036", "#4c525c"], grain: 0.6 },
  line: { w: 2, c: "#b9bec8" },
} as const;

/** The dark the table stands in, outside the rail. */
export const ROOM = "#0A0C10";

/** How dark the lamp's level takes the table at level 0: the mockup's `#shade`. */
export const SHADE_MAX = 0.85;

export function levelShade(level: number): number {
  "worklet";
  return (1 - level) * SHADE_MAX;
}

/** The band the rail fills, from the table's outer edge to the felt. */
export const RAIL_BAND = RAIL.wood.w + RAIL.line.w;

/** The mockup's `ringPath`: the rail's rounded rectangle, `d` points in from its outer edge. */
export function ringRect(d: number): { x: number; y: number; w: number; h: number; r: number } {
  "worklet";
  return { x: 62 + d, y: 2 + d, w: 750 - 2 * d, h: 398 - 2 * d, r: 170 - d };
}

export interface RingPainter {
  ring(d: number, width: number, colour: string, dash?: { intervals: number[]; phase: number }): void;
}

/** The mockup's `rng`: mulberry32. */
export function rng(seed: number): () => number {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const GRAIN_SEED = 5;
const RING_STEP = 0.3;

const hexRgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

/** The rim's cross-section, 0 at its outer edge: a padded body rolling away from the lamp. */
function bodyAt(t: number): number {
  const roll = Math.sin(Math.PI * Math.min(1, Math.max(0, t)));
  return 0.3 + 0.75 * roll + 0.95 * Math.exp(-(((t - 0.6) / 0.12) ** 2));
}

export function paintRail(p: RingPainter): void {
  const r = rng(GRAIN_SEED);
  const { wood, line } = RAIL;
  const base = hexRgb(wood.c[0]);
  for (let d = 0; d < wood.w - 0.01; d += RING_STEP) {
    const m = bodyAt((d + RING_STEP / 2) / wood.w) * (0.97 + 0.06 * r());
    p.ring(d + RING_STEP / 2, RING_STEP + 0.08, `rgb(${base.map((x) => Math.round(Math.min(255, x * m * 1.35))).join(",")})`);
  }
  p.ring(0.3, 0.6, "rgba(190,200,215,0.5)");
  p.ring(wood.w - 0.5, 1, "rgba(0,0,0,0.6)");
  const steps = 8;
  for (let i = 0; i < steps; i++) {
    const t = (i + 0.5) / steps;
    const v = 0.45 + 0.75 * Math.exp(-(((t - 0.35) / 0.22) ** 2));
    p.ring(wood.w + t * line.w, line.w / steps + 0.06, `rgb(${hexRgb(line.c).map((x) => Math.round(Math.min(255, x * v))).join(",")})`);
  }
}

/** `lightRail`'s two passes, as the colours a frame with flare `f` draws them in. */
export const RAIL_LIGHT = {
  softRadius: 620,
  soft: (f: number) => {
    "worklet";
    return [`rgba(255,214,150,${0.85 + 0.15 * f})`, "rgba(128,112,92,0.5)", "rgba(0,0,0,0.95)"];
  },
  softStops: [0, 0.45, 1],
  coatRadius: 340,
  coat: (f: number) => {
    "worklet";
    return [`rgba(255,236,200,${0.45 + 0.3 * f})`, "rgba(255,236,200,0)"];
  },
  coatInset: RAIL.wood.w * 0.32,
  coatWidth: 1.1,
};
