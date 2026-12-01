// The motes and the moth at rest as tracks (#2036 § 2.4): each mote's drift, twinkle and cone, and the moth's flight, precomputed
// from `lampStep` and `drawAir` in tests/e2e/fixtures/lantern-table/index.html (through air.ts, which holds their numbers), in
// that table's 874 × 402 points. A compositor plays them; nothing here runs per frame.
//
// JSX-free, runtime imports relative — docs/agents/checks.md, "Node's TypeScript loader".
import type { CSSAnimationKeyframes } from "react-native-reanimated";
import { bakeSway, trackAt as swayTrackAt } from "../../lib/swayTable.ts";
import { isDrawn, MOTE_ALPHA, MOTE_STRIDE, MOTES, M, moteAlpha, moteCone, mothPose, stepAir, twinkle, TWINKLE_RATE, TWINKLE_S, type Air, type MoteLight } from "./air.ts";
import { SWAY } from "./lampRig.ts";

/** The mockup steps at 60 Hz; a track stepped at the same rate wraps its motes on the same frame. */
const FRAME_S = 1 / 60;
/** The longest stretch of sway `swayFrom` bakes: a flight is 4 s, and a test follows the rig for 40. */
const SWAY_S = 60;
/** The wobble moves a mote 4.3 pt over 9 s: a stop a second keeps a loop within 0.3 pt of it. */
const STOP_S = 1;

export const FLIGHT_S = 4;
/** A wing beat is a 83 ms flicker, so the flight is sampled at the mockup's own 60 Hz. */
const FLIGHT_STEP_S = 1 / 60;

/** The lamp as a track reads it: where it points, unswayed, and the rig's sway phase and clock at the track's start. */
export interface RestLight {
  x: number;
  ly: number;
  level: number;
  r: number;
  ph: number;
  t: number;
}

export interface Stop {
  t: number;
  x: number;
  y: number;
}

/** The sway that began at `light`, as `lightAt` reads it. */
export const swayFrom = (light: Pick<RestLight, "ph" | "t">) => bakeSway(light, SWAY_S + FLIGHT_S + 1);

/** The lamp's light at `s` seconds into a track that began at `light`, whose sway is `sway`. */
export function lightAt(light: Omit<RestLight, "ph" | "t">, sway: readonly number[], s: number): MoteLight {
  return { lx: light.x + SWAY * swayTrackAt(sway, s), ly: light.ly, level: light.level, f: 0, r: light.r };
}

const between = (a: number, b: number, u: number) => a + (b - a) * u;

/** The stop pair around `s` and how far between them it falls. */
function around<T extends { t: number }>(stops: readonly T[], s: number): [T, T, number] {
  let lo = 0;
  let hi = stops.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (stops[mid].t <= s) lo = mid;
    else hi = mid;
  }
  const a = stops[lo];
  const b = stops[hi];
  return [a, b, b.t > a.t ? Math.min(1, Math.max(0, (s - a.t) / (b.t - a.t))) : 0];
}

/** What a reduced-motion table shows: every mote where it is, at its first twinkle, in the unswayed light. */
export function stillAlphas(air: Air, light: RestLight): number[] {
  const still = { lx: light.x, ly: light.ly, level: light.level, f: 0, r: light.r, freeze: 0 };
  return Array.from({ length: MOTES }, (_, i) => moteAlpha(air, i, still));
}

const percent = (s: number, span: number) => `${((s / span) * 100).toFixed(4)}%`;

/** Opacity is sampled this often: a twinkle's period is 4.83 s, so a step of 0.5 s keeps linear between stops within 0.03 of it. */
const ALPHA_STEP_S = 0.5;

export interface FlightStop {
  t: number;
  mx: number;
  my: number;
  sx: number;
  sy: number;
  /** The wings' width against their widest, and the shadow's against its widest. */
  wing: number;
  spread: number;
}

/** The moth's crossing from a flight that sets off `from` seconds into the track that began at `light`: `mothPose` at every step, the light swaying under it. */
export function buildFlight(light: Pick<RestLight, "x" | "ly" | "ph" | "t">, from = 0): FlightStop[] {
  const sway = swayFrom(light);
  const air: Air = { t: 0, m: new Float64Array(0), mothAt: Infinity, mothT: 0 };
  const stops: FlightStop[] = [];
  for (let n = 0; n * FLIGHT_STEP_S <= FLIGHT_S + 1e-9; n++) {
    const t = n * FLIGHT_STEP_S;
    air.t = t;
    const l = lightAt({ ...light, level: 1, r: 1 }, sway, from + t);
    const p = mothPose(air, { ...l, freeze: 0 })!;
    stops.push({ t, mx: p.mx, my: p.my, sx: p.sx, sy: p.sy, wing: p.wing / WING_HALF_MAX, spread: p.shadowRx / SHADOW_RX_MAX });
  }
  return stops;
}

export interface Flight {
  /** Seconds after the track's build at which the moth sets off. */
  s: number;
  stops: FlightStop[];
}

/** Where the moth is `s` seconds after the build, or null while none flies. */
export function mothAt(flights: readonly Flight[], s: number): FlightStop | null {
  const f = flights.find((x) => s >= x.s && s <= x.s + FLIGHT_S);
  if (!f) return null;
  const [a, b, u] = around(f.stops, s - f.s);
  return { t: s, mx: between(a.mx, b.mx, u), my: between(a.my, b.my, u), sx: between(a.sx, b.sx, u), sy: between(a.sy, b.sy, u), wing: between(a.wing, b.wing, u), spread: between(a.spread, b.spread, u) };
}

/** The moth's body or shadow at one stop of its flight. */
const mothStyle = (p: FlightStop, part: "body" | "shadow", opacity: number) => {
  const { translateX, translateY, scaleX } = part === "body" ? { translateX: p.mx, translateY: p.my, scaleX: p.wing } : { translateX: p.sx, translateY: p.sy, scaleX: p.spread };
  return { opacity, transform: [{ translateX }, { translateY }, { scaleX }] };
};

/** One flight as keyframes of its own: it plays once, from the moth's take-off, and its view goes when it has. */
export function flightKeyframes(stops: readonly FlightStop[], part: "body" | "shadow"): CSSAnimationKeyframes {
  const out: Record<string, object> = {};
  for (const p of stops) out[percent(p.t, FLIGHT_S)] = mothStyle(p, part, 1);
  return out as CSSAnimationKeyframes;
}

/** The widest of the mockup's wing beat (`3 + 4|sin(38 t)|`, a half of both wings) and of its shadow (`16 + 9|sin(40 t)|`). */
export const WING_HALF_MAX = 3.5;
export const SHADOW_RX_MAX = 25;

/** Whole twinkles a mote's loop lasts, by mote index mod 6: different lengths, so the motes never repeat together. */
export const LOOP_TWINKLES = [8, 9, 10, 11, 12, 13] as const;

export interface MoteLoop {
  i: number;
  r: number;
  ph: number;
  /** The air-clock time the loop starts: a zero of its own twinkle, so the jump back is drawn at alpha 0. */
  z: number;
  /** Seconds, a whole number of 1/hz. */
  L: number;
  /** How far round the loop the mote stands when the air's clock reads 0: spread over the motes, so no two reach their seam together. */
  o: number;
  /** Where the mote is, from 0 to `L`: linear between stops, a jump across a wrap. */
  drift: Stop[];
}

/** How far ahead of the frame tick the motes' steps are delayed: half a frame, so a step falls between two ticks and never on one. `frameMs` is the display's measured interval, 60 Hz when it is not a plausible one. */
export const offTickMs = (frameMs: number): number => (Number.isFinite(frameMs) && frameMs >= 4 && frameMs <= 34 ? frameMs : 1000 / 60) / 2;

/** The delay that starts a mote `place` seconds into its loop with its steps off the frame tick; the same offset for every mote on a display. */
export const moteDelayMs = (place: number, frameMs: number): number => -place * 1000 - offTickMs(frameMs);

const mod = (a: number, n: number) => ((a % n) + n) % n;
const GOLDEN = 0.6180339887;

/** The loops the motes play, each from the zero of its twinkle at or after `air.t`, simulated once and not per lamp: `loopKeyframes` folds the cone in. */
export function buildMoteLoops(air: Air, hz: number): MoteLoop[] {
  const loops: MoteLoop[] = Array.from({ length: MOTES }, (_, i) => {
    const ph = air.m[i * MOTE_STRIDE + M.ph];
    const L = Math.round(LOOP_TWINKLES[i % LOOP_TWINKLES.length] * TWINKLE_S * hz) / hz;
    const z = air.t + mod(1.5 * Math.PI - ph - TWINKLE_RATE * air.t, 2 * Math.PI) / TWINKLE_RATE;
    return { i, r: air.m[i * MOTE_STRIDE + M.r], ph, z, L, o: (0.15 + 0.7 * mod(i * GOLDEN, 1)) * L, drift: [] };
  });
  const sim: Air = { t: air.t, m: Float64Array.from(air.m), mothAt: Infinity, mothT: -1 };
  const frames = Math.ceil((Math.max(...loops.map((l) => l.z + l.L)) - air.t) / FRAME_S) + 1;
  const at = new Float64Array((frames + 1) * MOTES * 2);
  const record = (f: number) => {
    for (let i = 0; i < MOTES; i++) {
      at[(f * MOTES + i) * 2] = sim.m[i * MOTE_STRIDE + M.x];
      at[(f * MOTES + i) * 2 + 1] = sim.m[i * MOTE_STRIDE + M.y];
    }
  };
  record(0);
  for (let f = 1; f <= frames; f++) {
    stepAir(sim, FRAME_S, { freeze: 0 }, false, () => 0);
    record(f);
  }
  const whole = Math.round(STOP_S / FRAME_S);
  for (const loop of loops) {
    const f0 = Math.round((loop.z - air.t) / FRAME_S);
    const fN = f0 + Math.round(loop.L / FRAME_S);
    const pos = (f: number) => ({ x: at[(f * MOTES + loop.i) * 2], y: at[(f * MOTES + loop.i) * 2 + 1] });
    for (let f = f0; f <= fN; f++) {
      const t = f === fN ? loop.L : (f - f0) * FRAME_S;
      const p = pos(f);
      if (f > f0) {
        const q = pos(f - 1);
        if (Math.abs(p.x - q.x) > 100 || Math.abs(p.y - q.y) > 100) {
          const jump = Math.round(t * hz) / hz;
          while (loop.drift.length && loop.drift[loop.drift.length - 1]!.t >= jump - 1 / hz) loop.drift.pop();
          loop.drift.push({ t: jump - 1 / hz, x: q.x, y: q.y }, { t: jump, ...p });
          continue;
        }
      }
      if (f === f0 || f === fN || (f - f0) % whole === 0) loop.drift.push({ t, ...p });
    }
  }
  return loops;
}

/** Where the air's clock puts the mote in its loop, rounded to a step of the hold so every mote's steps land on the same instants. */
export function loopPlace(loop: MoteLoop, airNow: number, hz: number): number {
  return mod(Math.round(mod(airNow + loop.o, loop.L) * hz) / hz, loop.L);
}

const unswayed = (light: RestLight): MoteLight => ({ lx: light.x, ly: light.ly, level: light.level, f: 0, r: light.r });

/** The mote's cone in the lamp's unswayed light `place` seconds into its loop, `MOTE_ALPHA` included, before the twinkle. */
function loopCone(loop: MoteLoop, light: RestLight, place: number): number {
  const [a, b, u] = around(loop.drift, place);
  return moteCone(between(a.x, b.x, u), between(a.y, b.y, u), unswayed(light)) * MOTE_ALPHA;
}

/** The mote's alpha `place` seconds into its loop in the lamp's unswayed light: the cone times the twinkle. */
export const loopAlpha = (loop: MoteLoop, light: RestLight, place: number): number => loopCone(loop, light, place) * twinkle(loop.z + place, loop.ph);

/** A loop's keyframes under `light`, or null where the light never lights the mote: its box, a radius off its centre, at every drift stop, and its alpha there and every 0.5 s between, nothing at the jump back. */
export function loopKeyframes(loop: MoteLoop, light: RestLight, hold?: { hz: number; fn: (steps: number) => unknown }): CSSAnimationKeyframes | null {
  const at = new Map<string, number>();
  for (const p of loop.drift) at.set(percent(p.t, loop.L), p.t);
  for (let t = 0; t < loop.L; t += ALPHA_STEP_S) at.set(percent(t, loop.L), t);
  const stops = [...at].sort((x, y) => x[1] - y[1]);
  if (!isDrawn(Math.max(...stops.map(([, t]) => loopCone(loop, light, t))))) return null;
  const out: Record<string, object> = {};
  stops.forEach(([key, t], k) => {
    const [a, b, u] = around(loop.drift, t);
    const style = {
      transform: [{ translateX: between(a.x, b.x, u) - loop.r }, { translateY: between(a.y, b.y, u) - loop.r }],
      opacity: t === 0 || t === loop.L ? 0 : loopAlpha(loop, light, t),
    };
    const next = stops[k + 1];
    out[key] = hold && next ? { ...style, animationTimingFunction: hold.fn(Math.max(1, Math.round((next[1] - t) * hold.hz))) } : style;
  });
  return out as CSSAnimationKeyframes;
}

/** The keyframes of every loop under each lamp target it has met, the last `size` kept: a lap of the table builds each target once. */
export function createLoopCache(loops: readonly MoteLoop[], size: number, build: typeof loopKeyframes = loopKeyframes) {
  const kept = new Map<string, (CSSAnimationKeyframes | null)[]>();
  return (light: RestLight, hold?: Parameters<typeof loopKeyframes>[2]) => {
    const key = `${light.x},${light.ly},${light.r},${light.level}`;
    let sets = kept.get(key);
    if (!sets) {
      sets = loops.map((loop) => build(loop, light, hold));
      kept.set(key, sets);
      if (kept.size > size) kept.delete(kept.keys().next().value!);
    }
    return { key, sets };
  };
}
