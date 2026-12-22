// The felt at rest (#1252 § The lamp): a lamp that has come to rest sways SWAY points either side about its target, and the
// felt shows that as two baked frames, the light at either end of the sway, A drawn and B laid over it at an
// opacity the compositor moves. This is the decisions: when the table is at rest, what the canvas draws for
// it, and the track B's opacity follows.
//
// JSX-free, runtime imports relative — docs/agents/checks.md, "Node's TypeScript loader".

import type { CSSAnimationKeyframes } from "react-native-reanimated";
import { bakeSway, TRACK_SECONDS, TRACK_STEP, trackAt } from "../../lib/swayTable.ts";
import { GLOSS_POINT_STEP, type GlossLight } from "./cardGloss.ts";
import { FLARE_SEEN } from "./feltShader.ts";
import { FELT_STEP, lightX, lightY, SWAY, SWAY_KICKED, type Lamp } from "./lampRig.ts";

/** What the canvas draws of the lamp: the light point, its reach and level, and how far the cloth crosses from end A to end B. */
export interface Shown {
  lx: number;
  ly: number;
  f: number;
  r: number;
  level: number;
  lean: number;
}

/** Before the first frame: it differs from any lamp in every field. */
export const NOT_SHOWN: Shown = {
  lx: NaN,
  ly: NaN,
  f: NaN,
  r: NaN,
  level: NaN,
  lean: NaN,
};

/** Design points the lamp may lie from its target and still be at it; under the 0.5 pt step the felt redraws on. */
const AT_TARGET = 0.25;
const AT_REACH = 0.02;
/** The kick's swing beyond the sway, in points, under which the sway is the sway. */
const KICK_SEEN = 0.1;
const LEVEL_SEEN = 1 / 1024;

const clamp01 = (v: number) => {
  "worklet";
  return Math.min(1, Math.max(0, v));
};

const restedWithin = (s: Lamp, atTarget: number) => {
  "worklet";
  return (
    Math.abs(s.x - s.tx) < atTarget &&
    Math.abs(s.y - s.ty) < atTarget &&
    Math.abs(s.r - s.tr) < AT_REACH &&
    s.flare < FLARE_SEEN &&
    s.kick * SWAY_KICKED < KICK_SEEN &&
    Math.abs(s.lvlT - s.lvl) < LEVEL_SEEN &&
    s.freeze === 0
  );
};

/** Whether nothing but the sway moves the light: arrived, no aim waiting, unflared, unkicked, at its level, and running. */
export function isRested(s: Lamp): boolean {
  "worklet";
  return s.next === null && restedWithin(s, AT_TARGET);
}

/** `isRested` as a gloss sees it: a glide's tail under the step no gloss shows is at rest, drawn by a gloss baked at the target. */
export function glossRested(s: Lamp): boolean {
  "worklet";
  return restedWithin(s, GLOSS_POINT_STEP);
}

/** Whether the felt draws an end of the lamp's sway, not the lamp as it is: `side` names one, and the lamp has rested. */
export function showsEnd(s: Lamp, side: number): boolean {
  "worklet";
  return side !== 0 && isRested(s);
}

/** Whether the compositor carries all a lamp does, so the rig may stop stepping it until something moves it: an end shown, swaying. */
export function endsCarry(s: Lamp, side: number, reduced: boolean): boolean {
  "worklet";
  return !reduced && showsEnd(s, side);
}

/** How far the light is from end A toward end B, 0 to 1. */
export function leanOf(s: Lamp): number {
  "worklet";
  return clamp01(0.5 + (s.lx - s.tx) / (2 * SWAY));
}

/** The light of a rested lamp with its sway at `sway` points: end A at `-SWAY`, end B at `SWAY`, the centre at 0. */
export function endLamp(s: Lamp, sway: number): Shown {
  "worklet";
  return {
    lx: lightX(s.tx, sway),
    ly: lightY(s.ty),
    f: 0,
    r: s.tr,
    level: clamp01(s.lvlT),
    lean: 0.5 + sway / (2 * SWAY),
  };
}

/** `side` -1 draws end A of a rested lamp and 1 end B; 0, or a lamp that has moved, the lamp as it is. */
export function shownLamp(s: Lamp, side: number): Shown {
  "worklet";
  if (!showsEnd(s, side))
    return {
      lx: s.lx,
      ly: s.ly,
      f: s.f,
      r: s.r,
      level: s.level,
      lean: leanOf(s),
    };
  return endLamp(s, side * SWAY);
}

/** `held` while the canvas would draw what it drew, so that nothing redraws for a sway the compositor carries. */
export function nextShown(held: Shown, s: Lamp, side: number): Shown {
  "worklet";
  const next = shownLamp(s, side);
  const same =
    next.lx === held.lx &&
    next.ly === held.ly &&
    next.f === held.f &&
    next.r === held.r &&
    next.level === held.level &&
    next.lean === held.lean;
  return same ? held : next;
}

export interface EndTrack {
  /** The sway, -1 to 1, at each `TRACK_STEP`: what `keyframes` are the opacity of. */
  sway: readonly number[];
  /** `swaySteps` of it where the track holds; undefined where it plays linear between stops. */
  steps: string | undefined;
  keyframes: CSSAnimationKeyframes;
  /** One pass, in milliseconds. */
  duration: number;
  /** The rig's clock when the track starts: a track `s` seconds in is the light at rig time `t + s`. */
  t: number;
}

/** Where the light of a lamp at rest is, as a gloss reads it: the centre of its sway. */
export function restLight(s: Lamp): GlossLight {
  "worklet";
  const e = endLamp(s, 0);
  return { lx: e.lx, ly: e.ly, level: e.level, r: e.r, t: s.t };
}

/** End B's weight at a sway of `v`, -1 to 1: end A's is the rest. */
export const endWeight = (v: number) => 0.5 + 0.5 * v;

/** Half the felt's invisible light step (`FELT_STEP`) in sway units: a band held at its centre is a quarter of that off, which is all the handoff's 0.5 pt (`restEnds.spec.ts`) leaves over the baked track's own 0.26 pt. */
export const SWAY_BAND = FELT_STEP / 2 / SWAY;

/**
 * A held sway as a `linear()` table of `endWeight`: it steps only where the sway crosses into another band of `SWAY_BAND`
 * and holds that band's centre, so the compositor draws no frame between two the eye cannot tell apart.
 */
export function swaySteps(sway: readonly number[]): string {
  const last = sway.length - 1;
  const bandOf = (v: number) => Math.floor(v / SWAY_BAND);
  const steps: string[] = [];
  let from = 0;
  const hold = (band: number, to: number) => {
    const centre = Math.max(-1, Math.min(1, (band + 0.5) * SWAY_BAND));
    steps.push(`${+endWeight(centre).toFixed(6)} ${(from * 100).toFixed(4)}% ${(to * 100).toFixed(4)}%`);
    from = to;
  };
  let band = bandOf(sway[0]!);
  for (let i = 0; i < last; i++) {
    const to = bandOf(sway[i + 1]!);
    while (band !== to) {
      const up = to > band;
      const edge = (up ? band + 1 : band) * SWAY_BAND;
      hold(band, (i + (edge - sway[i]!) / (sway[i + 1]! - sway[i]!)) / last);
      band += up ? 1 : -1;
    }
  }
  hold(band, 1);
  return `linear(${steps.join(", ")})`;
}

/** A baked sway, and its `swaySteps` where the track holds. */
export type BakedSway = Pick<EndTrack, "sway" | "steps">;

/** A CSS animation's keyframes along a baked sway: `of` takes the sway, -1 to 1, and must be affine in it, since a held track is its two ends and the table between them. */
export function swayKeyframes({ sway, steps }: BakedSway, of: (v: number) => object): CSSAnimationKeyframes {
  if (steps !== undefined) return { "0%": { ...of(-1), animationTimingFunction: steps }, "100%": of(1) } as CSSAnimationKeyframes;
  const last = sway.length - 1;
  return Object.fromEntries(sway.map((v, i) => [`${((i / last) * 100).toFixed(4)}%`, of(v)])) as CSSAnimationKeyframes;
}

/** End B's opacity from the rig's `ph` and `t`, sampled `TRACK_STEP` apart for `TRACK_SECONDS`; `holds` where the browser may step it (`ambientSteps`). */
export function endTrack(ph: number, t: number, holds = false): EndTrack {
  const sway = bakeSway({ ph, t }, TRACK_SECONDS);
  const steps = holds ? swaySteps(sway) : undefined;
  return { sway, steps, keyframes: swayKeyframes({ sway, steps }, (v) => ({ opacity: endWeight(v) })), duration: (sway.length - 1) * TRACK_STEP * 1000, t };
}

/** Seconds before a track ends that the next is baked: an animation loops back to its start. */
export const REBAKE_BEFORE = 2;
/** How long what an end draws holds still before the table is shown as ends again: a debounce, not a motion step. */
export const QUIET_MS = 250;

/** Points the compositor's light may lie off the rig's before the animation is moved to where the rig is. */
export const DRIFT_PT = 0.2;
/** How often the animation is held against the rig: at the rate a rig that stalls drifts (5% slow, 1 pt a second), the two are never 0.5 pt apart between checks. A polling cadence, not a motion step. */
export const DRIFT_CHECK_MS = 250;

/** The rig's place in a track baked at rig time `t`, in seconds; past `TRACK_SECONDS - REBAKE_BEFORE` the track is spent. */
export function placeOf(track: Pick<EndTrack, "t">, rigT: number): number {
  return rigT - track.t;
}

/**
 * How far the light the animation plays, `playing` seconds into its pass, is from the rig's at `place`, in points. The rig
 * steps at most `MAX_DT` a frame, so a page that stalls runs it behind the wall clock the animation keeps.
 */
export function driftPt(sway: readonly number[], playing: number, place: number): number {
  return Math.abs(trackAt(sway, playing) - trackAt(sway, place)) * SWAY;
}

export type Steering = { kind: "none" } | { kind: "rebake" } | { kind: "steer"; place: number };

/**
 * What each check of a playing track does: bake another when the animation is gone or the rig has run out of the track,
 * move the animation to the rig's place when the light is `DRIFT_PT` off, nothing otherwise. `playing` is the animation's
 * place in its pass, null if it has none; `rigT` the rig's clock.
 */
export function steering(track: Pick<EndTrack, "sway" | "t">, playing: number | null, rigT: number): Steering {
  const place = placeOf(track, rigT);
  if (playing === null || place > TRACK_SECONDS - REBAKE_BEFORE) return { kind: "rebake" };
  return driftPt(track.sway, playing, place) > DRIFT_PT ? { kind: "steer", place } : { kind: "none" };
}
