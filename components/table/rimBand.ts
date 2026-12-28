// The light plays send along the table's rim, as one band: how bright and of what colour the rim is at each of its knots, which
// both effects layers draw as one stroke in one gradient.
//
// JSX-free, runtime imports relative — docs/agents/checks.md, "Node's TypeScript loader".
import { RimLight } from "../../lib/tokens.ts";
import { litBy } from "../impact.ts";
import { RIM_ART } from "./clothRect.ts";
import { rimAt, RIM_RUN } from "./lampLight.ts";
import { rgb, type Landed } from "./particles.ts";
import { bandEnds, bandLight, legsOf, showOf, type Cue, type Leg, type RimRun } from "./playShow.ts";

/** What is needed of a play to light the rim for it. */
export interface Lights extends Pick<Landed, "from" | "rim"> { tier: Landed["tier"] | Cue; grade: Pick<Landed["grade"], "height" | "suit"> }

/** One run on its way, `ms` since its play's contact. */
export interface RimBand { run: RimRun; legs: readonly Leg[]; col: readonly [number, number, number]; ms: number }

export const KNOTS = 56;
const { rimW, corner, rim } = RIM_ART;
const [IN, FOOT] = [rim / 2, rimAt(0).y];
/** The middle the gradient turns about, half a turn from the rim's left foot over its head to its right one. */
export const RIM_MIDDLE = { x: rimW / 2, y: FOOT };
export const RIM_PATH = `M${IN} ${FOOT}V${corner}A${corner - IN} ${corner - IN} 0 0 1 ${corner} ${IN}H${rimW - corner}A${corner - IN} ${corner - IN} 0 0 1 ${rimW - IN} ${corner}V${FOOT}`;
/** How far along the rim each knot stands. */
export const KNOT_S = Array.from({ length: KNOTS }, (_, i) => (i * RIM_RUN) / (KNOTS - 1));
/** Where each knot stands on the whole turn, 0 at the left foot. */
export const KNOT_TURNS = KNOT_S.map((s) => {
  const { x, y } = rimAt(s);
  return Math.max(0, Math.atan2(FOOT - y, RIM_MIDDLE.x - x)) / (2 * Math.PI);
});
/** Drawn over one another, in the picture's units: a wide breath of the light, and its heart on the rim's crown. */
export const RIM_STROKES = [{ wide: 22, light: 0.14 }, { wide: 11, light: 0.3 }, { wide: 4.5, light: 0.95 }] as const;

/** `rollMs`: how long its cards take to touch, for a play whose light walks with them and is lit at the first. */
export function rimBands(l: Lights, rollMs = 0): RimBand[] {
  "worklet";
  const { rolls, rim: runs } = showOf(l.tier, l.grade.height, false);
  if (!l.rim || rolls !== rollMs > 0) return [];
  return runs.map((run) => ({ run: { ...run, runMs: run.runMs + rollMs }, legs: legsOf(run.way, l.from), col: rgb(run.metal === "suit" ? RimLight.suits[l.grade.suit ?? "hearts"] : RimLight[run.metal]), ms: 0 }));
}

export const landedLights = (l: Landed): Lights => {
  "worklet";
  const { tier, by } = litBy(l);
  return { tier, from: by, grade: l.grade, rim: l.rim };
};

export const bandOver = ({ run, legs, ms }: RimBand): boolean => {
  "worklet";
  return ms >= bandEnds(run, legs);
};

/** Writes each knot's red, green, blue and alpha, 0–1. */
export function layBands(bands: readonly RimBand[], out: Float32Array): void {
  "worklet";
  for (let i = 0; i < KNOTS; i++) {
    let [r, g, b, all] = [0, 0, 0, 0];
    for (const { run, legs, col, ms } of bands) {
      const light = bandLight(run, legs, KNOT_S[i], ms);
      r += col[0] * light;
      g += col[1] * light;
      b += col[2] * light;
      all += light;
    }
    const o = 4 * i;
    // A dark knot keeps the colour, or the light would run out into grey.
    const [r0, g0, b0] = bands.length > 0 ? bands[0].col : [1, 1, 1];
    out[o] = all > 0 ? r / all : r0;
    out[o + 1] = all > 0 ? g / all : g0;
    out[o + 2] = all > 0 ? b / all : b0;
    out[o + 3] = Math.min(1, all);
  }
}
