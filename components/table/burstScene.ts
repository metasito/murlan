// Everything one frame of the effects layer steps and draws from, the same on either platform: the particles, and a
// bomb's rings running out over the cloth.
//
// JSX-free, runtime imports relative — docs/agents/checks.md, "Node's TypeScript loader".
import { isBombTier, shockWave, WAVE_COUNT, WAVES_MS } from "../impact.ts";
import { createParticles, landingSpawns, LATE, pace, PARTICLE_BUDGET, spawn, step, type Landed, type Particles, type ParticleSpawn, type Rng } from "./particles.ts";
import { DRAW_STRIDE, layout } from "./particleSprites.ts";

export interface Ring {
  r: number;
  opacity: number;
}

export interface BurstScene {
  s: Particles;
  d: Float32Array;
  /** Milliseconds since a bomb struck at `x`, `y`; -1 with none running. */
  ringing: number;
  x: number;
  y: number;
  rings: Ring[];
  late: number;
}

export function createBurstScene(): BurstScene {
  return {
    s: createParticles(),
    d: new Float32Array(PARTICLE_BUDGET * DRAW_STRIDE),
    ringing: -1,
    x: 0,
    y: 0,
    rings: Array.from({ length: WAVE_COUNT }, () => ({ r: 0, opacity: 0 })),
    late: 0,
  };
}

/** Nothing is flying and nothing rings. */
export function burstIdle(v: BurstScene): boolean {
  "worklet";
  return !v.s.live && v.ringing < 0;
}

export function throwInto(v: BurstScene, spawns: readonly ParticleSpawn[]): void {
  "worklet";
  for (const p of spawns) spawn(v.s, p);
}

export function landInto(v: BurstScene, l: Landed, dust: string, k: number, rng: Rng): void {
  "worklet";
  throwInto(v, landingSpawns(l, dust, k, rng));
  if (!isBombTier(l.tier)) return;
  v.ringing = 0;
  v.x = l.x;
  v.y = l.y;
}

/** Steps the scene by a frame of `frameMs` and lays it out into `v.d` and `v.rings`; a ring runs out to `reach`. */
export function stepBurst(v: BurstScene, frameMs: number, reach: number): void {
  "worklet";
  v.late = pace(v.s, v.late, frameMs);
  const ms = Math.min(LATE.longest, frameMs);
  step(v.s, ms / 1000);
  layout(v.s, v.d);
  if (v.ringing < 0) return;
  v.ringing += ms;
  for (let i = 0; i < v.rings.length; i++) {
    const { opacity, scale } = shockWave(v.ringing, i);
    v.rings[i].r = scale * reach;
    v.rings[i].opacity = opacity;
  }
  if (v.ringing >= WAVES_MS) v.ringing = -1;
}
