// The rim's light as the app draws it: short pieces end to end, each a window on one picture of the light. The web strokes the
// same knots with one gradient (particleLayer.web.tsx).
//
// JSX-free, runtime imports relative — docs/agents/checks.md, "Node's TypeScript loader".
import type { Rect } from "../tableLayout.ts";
import { RIM_ART } from "./clothRect.ts";
import { rimAt, RIM_RUN, RIM_TURNS } from "./lampLight.ts";
import { everLit } from "./playShow.ts";
import { KNOTS, KNOT_S, rimBands, type Lights } from "./rimBand.ts";

/** That picture (scripts/art/table/finish.py): it goes from none of the light to all of it, from left to right. */
export const RIM_LIGHT = { thick: 26, levels: 256, spare: 8 };
export interface RimStep { ends: readonly [number, number]; bends: boolean; knot: number; from: number; to: number }

const stepsOf = (mixed: boolean): readonly RimStep[] => {
  const { from, to } = RIM_TURNS;
  const turns = [from, to, RIM_RUN - to, RIM_RUN - from];
  const inTurn = (s: number) => (s > from && s < to) || (s > RIM_RUN - to && s < RIM_RUN - from);
  const ends = [...KNOT_S, ...KNOT_S.slice(1).map((s, i) => (s + KNOT_S[i]) / 2).filter((s) => mixed || inTurn(s)), ...turns].sort((a, b) => a - b);
  return ends.slice(1).map((end, i) => {
    const s = ends[i];
    const middle = (s + end) / 2;
    const knot = Math.min(KNOTS - 2, Math.floor((middle / RIM_RUN) * (KNOTS - 1)));
    const share = (at: number) => (at - KNOT_S[knot]) / (KNOT_S[knot + 1] - KNOT_S[knot]);
    return { ends: [s, end], bends: inTurn(middle), knot, from: share(s), to: share(end) };
  });
};
/** Between the knots, and the corners in halves of that, so that none is seen to be straight. Each has one colour: where a play's light is of two that pass into each other, all are halves. */
export const RIM_STEPS = { plain: stepsOf(false), mixed: stepsOf(true) };
export type RimSteps = keyof typeof RIM_STEPS;

/** How much of a pixel the pieces round a corner lie over one another: their slanting edges are drawn soft, and end to end would leave a line between them. */
const OVER = 0.15;
/** Where each step lies in the window, by its middle: all but those round a corner end on whole pixels, for the same reason. */
export function rimLies(steps: readonly RimStep[], at: Rect, density: number): { x: number; y: number; turn: number; long: number }[] {
  const unit = at.w / RIM_ART.rimW;
  const { from, to } = RIM_TURNS;
  const whole = (s: number) => {
    const across = s >= to && s <= RIM_RUN - to;
    if (!across && s > from && s < RIM_RUN - from) return s;
    const { x, y } = rimAt(s);
    const lies = density * (across ? at.x + x * unit : at.y + y * unit);
    const moved = (Math.round(lies) - lies) / density / unit;
    return s + (across || s > RIM_RUN / 2 ? moved : -moved);
  };
  return steps.map(({ ends, bends }) => {
    const [start, end] = ends.map(whole);
    const { x, y, turn } = rimAt((start + end) / 2);
    return { x: at.x + x * unit, y: at.y + y * unit, turn, long: (end - start) * unit + (bends ? OVER / density : 0) };
  });
}

/** A light more even than this along a step is drawn as uneven as this. */
const EVEN = 0.01;
/** Where the picture lies in a step's window, 1 wide, and how much wider than it, for the light `rim` has there; null for none. */
export function stepLight(rim: Float32Array, { knot, from, to }: RimStep): { x: number; wide: number } | null {
  "worklet";
  const [a, b] = [rim[4 * knot + 3], rim[4 * knot + 7]];
  if (a === 0 && b === 0) return null;
  const rise = (b - a) * (to - from);
  const steep = Math.abs(rise) < EVEN ? EVEN : rise;
  return { x: (0.5 - a - ((b - a) * (from + to)) / 2) / steep, wide: 1 / steep };
}

/** The rim's colour, or each step's where it is not all one. */
export function stepColours(rim: Float32Array, steps: readonly RimStep[]): string | readonly string[] {
  "worklet";
  const all = steps.map(({ knot, from, to }) => {
    const share = (from + to) / 2;
    const [r, g, b] = [0, 1, 2].map((i) => Math.round(255 * (rim[4 * knot + i] * (1 - share) + rim[4 * knot + 4 + i] * share)));
    return `rgb(${r},${g},${b})`;
  });
  return all.every((one) => one === all[0]) ? all[0] : all;
}

/** Between which knots a play's light will ever be, whether it is lit as it lands or walks with its cards, and whether it is of one colour. */
export function litGaps(l: Lights): { gaps: boolean[]; steps: RimSteps } {
  const bands = [...rimBands(l), ...rimBands(l, 1)];
  const gaps = KNOT_S.slice(1).map((_, knot) => bands.some(({ run, legs }) => everLit(run, legs, KNOT_S[knot]) || everLit(run, legs, KNOT_S[knot + 1])));
  return { gaps, steps: new Set(bands.map(({ col }) => col.join())).size > 1 ? "mixed" : "plain" };
}
