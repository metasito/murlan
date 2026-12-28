// Everything one frame of the effects layer steps and draws from, the same on either platform.
//
// JSX-free, runtime imports relative — docs/agents/checks.md, "Node's TypeScript loader".
import { createParticles, landingSpawns, LATE, pace, PARTICLE_BUDGET, spawn, step, type Landed, type Particles, type ParticleSpawn, type Rng } from "./particles.ts";
import { DRAW_STRIDE, layout } from "./particleSprites.ts";
import { bandOver, KNOTS, landedLights, layBands, rimBands, type Lights, type RimBand } from "./rimBand.ts";

export interface BurstScene {
  s: Particles;
  d: Float32Array;
  bands: RimBand[];
  /** The rim's knots as `bands` light them (`layBands`). */
  rim: Float32Array;
  late: number;
}

export function createBurstScene(): BurstScene {
  return {
    s: createParticles(),
    d: new Float32Array(PARTICLE_BUDGET * DRAW_STRIDE),
    bands: [],
    rim: new Float32Array(KNOTS * 4),
    late: 0,
  };
}

/** Nothing is flying. */
export function burstIdle(v: BurstScene): boolean {
  "worklet";
  return !v.s.live && v.bands.length === 0;
}

export function throwInto(v: BurstScene, spawns: readonly ParticleSpawn[]): void {
  "worklet";
  for (const p of spawns) spawn(v.s, p);
}

/** Light along the rim that no landing sets off: of a play whose cards have begun to touch and that walks with them, `rollMs` long, or of a cue. */
export function lightInto(v: BurstScene, l: Lights, rollMs = 0): void {
  "worklet";
  v.bands = [...v.bands, ...rimBands(l, rollMs)];
}

export function landInto(v: BurstScene, l: Landed, dust: string, k: number, rng: Rng): void {
  "worklet";
  throwInto(v, landingSpawns(l, dust, k, rng));
  lightInto(v, landedLights(l));
}

/** Steps the scene by a frame of `frameMs` and lays it out into `v.d`. */
export function stepBurst(v: BurstScene, frameMs: number): void {
  "worklet";
  v.late = pace(v.s, v.late, frameMs);
  const ms = Math.min(LATE.longest, frameMs);
  step(v.s, ms / 1000);
  layout(v.s, v.d);
  for (const band of v.bands) band.ms += ms;
  v.bands = v.bands.filter((band) => !bandOver(band));
  layBands(v.bands, v.rim);
}
