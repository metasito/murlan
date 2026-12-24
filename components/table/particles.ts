// The one particle simulation every table moment spawns into, in the window's own points: `k` is the
// table's scale, and a speed or a size below is at scale 1. It draws nothing, and game information never
// passes through it.
//
// JSX-free, runtime imports relative — docs/agents/checks.md, "Node's TypeScript loader".
import { BombFx, SuitPieces } from "../../lib/tokens.ts";
import { dustOf, isBombTier, type ImpactTier } from "../impact.ts";
import { E2E_FAST } from "../../lib/e2eConfig.ts";

/** mulberry32. */
function seeded(seed: number): () => number {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const SUITS = ["spades", "hearts", "clubs", "diamonds"] as const;
/** `ember`: a dot in its own halo; `soft`: a puff; `spark`: a line back along its flight. */
export type ParticleShape = "dot" | "ember" | "soft" | "spark" | (typeof SUITS)[number];
export const SHAPES: readonly ParticleShape[] = ["dot", "ember", "soft", "spark", ...SUITS];

export interface ParticleSpawn {
  x: number;
  y: number;
  vx?: number;
  vy?: number;
  g?: number;
  /** Per 60 fps frame. */
  drag?: number;
  life?: number;
  /** Seconds before it is seen and moves. */
  delay?: number;
  /** A radius; a spark's width. */
  size?: number;
  /** Points a second its radius grows. */
  grow?: number;
  /** Radians, and radians a second. */
  turn?: number;
  spin?: number;
  /** A suit piece's turn on its upright axis, in radians a second. */
  tumble?: number;
  /** `#rrggbb`. */
  col?: string;
  alpha?: number;
  shape?: ParticleShape;
}

export const PARTICLE_BUDGET = 200;

/** Offsets into one particle's `STRIDE` floats of `Particles.f`; `shape` indexes `SHAPES`, `r`…`a` are 0–1, and `life` stands above `max` until its delay is over. */
export const P = { x: 0, y: 1, vx: 2, vy: 3, g: 4, drag: 5, life: 6, max: 7, size: 8, grow: 9, turn: 10, spin: 11, shape: 12, r: 13, gr: 14, b: 15, a: 16, tumble: 17 } as const;
export const STRIDE = 18;

/** The live particles are `f`'s first `live × STRIDE` floats, in no particular order. */
export interface Particles {
  live: number;
  dropped: number;
  /** How many may be live: the budget, or less where frames ran late (`pace`). */
  cap: number;
  readonly f: Float32Array;
}

export type Rng = () => number;

const E2E_SEED = 1261;

/** The table's random source: a build the e2e harness made draws the same bursts every run. */
export function tableRng(): Rng {
  return E2E_FAST ? seeded(E2E_SEED) : Math.random;
}

/** What the layer hands its owner: the way in for what is not a landing. */
export interface ParticleEmitter {
  emit(spawns: readonly ParticleSpawn[]): void;
}

export function createParticles(budget: number = PARTICLE_BUDGET): Particles {
  return { live: 0, dropped: 0, cap: budget, f: new Float32Array(budget * STRIDE) };
}

export function rgb(col: string): [number, number, number] {
  "worklet";
  const n = parseInt(col.slice(1), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

/** Over the cap the spawn is dropped and counted: a live particle is never evicted. */
export function spawn(s: Particles, p: ParticleSpawn): boolean {
  "worklet";
  if (s.live >= s.cap) {
    s.dropped++;
    return false;
  }
  const f = s.f;
  const o = s.live * STRIDE;
  const [r, g, b] = rgb(p.col ?? "#ffffff");
  const life = p.life || 1;
  f[o + P.x] = p.x;
  f[o + P.y] = p.y;
  f[o + P.vx] = p.vx ?? 0;
  f[o + P.vy] = p.vy ?? 0;
  f[o + P.g] = p.g ?? 0;
  f[o + P.drag] = p.drag ?? 1;
  f[o + P.life] = life + (p.delay ?? 0);
  f[o + P.max] = life;
  f[o + P.size] = p.size ?? 2;
  f[o + P.grow] = p.grow ?? 0;
  f[o + P.turn] = p.turn ?? 0;
  f[o + P.spin] = p.spin ?? 0;
  f[o + P.shape] = SHAPES.indexOf(p.shape ?? "dot");
  f[o + P.r] = r;
  f[o + P.gr] = g;
  f[o + P.b] = b;
  f[o + P.a] = p.alpha ?? 1;
  f[o + P.tumble] = p.tumble ?? 0;
  s.live++;
  return true;
}

export function step(s: Particles, dt: number): void {
  "worklet";
  const f = s.f;
  for (let i = s.live - 1; i >= 0; i--) {
    const o = i * STRIDE;
    const waiting = f[o + P.life] - f[o + P.max];
    f[o + P.life] -= dt;
    if (waiting >= dt) continue;
    if (f[o + P.life] <= 0) {
      s.live--;
      f.copyWithin(o, s.live * STRIDE, (s.live + 1) * STRIDE);
      continue;
    }
    const dr = Math.pow(f[o + P.drag], dt * 60);
    f[o + P.vx] *= dr;
    f[o + P.vy] = f[o + P.vy] * dr + f[o + P.g] * dt;
    f[o + P.x] += f[o + P.vx] * dt;
    f[o + P.y] += f[o + P.vy] * dt;
    f[o + P.size] += f[o + P.grow] * dt;
    f[o + P.turn] += f[o + P.spin] * dt;
  }
}

/** The particle at float offset `o`: unseen until its delay is over, then its fade over its last two thirds, times its own alpha. */
export function alpha(f: Float32Array, o: number): number {
  "worklet";
  const left = f[o + P.life] / f[o + P.max];
  if (left > 1) return 0;
  return Math.min(1, left * 1.5) * f[o + P.a];
}

/** Frames this late, this many of them in one burst, and the cap comes down to this share of itself, never under `least`; none stands for more than `longest`, so a page that stalled picks its burst up where it was. */
export const LATE = { ms: 24, frames: 4, keep: 0.6, least: 50, longest: 50 } as const;

/** The late frames counted after one of `frameMs`, taking the cap down as they add up: a phone that cannot keep up is asked for less, and is never asked for more again. */
export function pace(s: Particles, late: number, frameMs: number): number {
  "worklet";
  if (frameMs < LATE.ms) return late;
  if (late + 1 < LATE.frames) return late + 1;
  s.cap = Math.max(LATE.least, Math.floor(s.cap * LATE.keep));
  return 0;
}

const TAU = Math.PI * 2;

/** The cards a landing left on the cloth: their middle, and how much of it they cover. */
export interface Landed {
  tier: ImpactTier;
  cards: number;
  x: number;
  y: number;
  w: number;
  h: number;
}

/** How long each kind lives, in seconds, from and to. */
const LIFE = { puff: [0.3, 0.5], mote: [0.35, 0.8], run: [0.35, 0.7], speck: [0.3, 0.6], thrown: [1.1, 1.8], falling: [1.5, 2.1] } as const;
const PUFF_ALPHA = 0.34;
const MOTE_ALPHA = 0.8;

/** What a play raises off the cloth, out from under its cards on every side: `dust` is the cloth's own colour, lighter. */
function dustSpawns(l: Landed, dust: string, k: number, rng: Rng): ParticleSpawn[] {
  "worklet";
  const R = (a: number, b: number) => a + rng() * (b - a);
  const force = dustOf(l.tier);
  const out: ParticleSpawn[] = [];
  const puffs = Math.round(8 + 16 * force);
  const motes = Math.round(6 + 26 * force);
  for (let i = 0; i < puffs + motes; i++) {
    const a = i < puffs ? ((i + rng()) / puffs) * TAU : R(0, TAU);
    const c = Math.cos(a);
    const s = Math.sin(a);
    // From where the ray at `a` leaves the cards' box.
    const edge = Math.min(l.w / 2 / Math.max(1e-6, Math.abs(c)), l.h / 2 / Math.max(1e-6, Math.abs(s)));
    if (i < puffs) {
      const from = edge - 5 * k;
      const v = R(50, 90) * (0.5 + force) * k;
      out.push({ x: l.x + c * from, y: l.y + s * from, vx: c * v, vy: s * v, drag: 0.9, life: R(...LIFE.puff) * (0.8 + 0.5 * force), size: R(7, 11) * k, grow: 26 * force * k, col: dust, alpha: PUFF_ALPHA, shape: "soft" });
    } else {
      const v = R(50, 190) * (0.4 + force) * k;
      out.push({ x: l.x + c * edge, y: l.y + s * edge, vx: c * v, vy: s * v, drag: 0.9, life: R(...LIFE.mote), size: R(0.6, 1.3) * k, col: dust, alpha: MOTE_ALPHA });
    }
  }
  return out;
}

const RUN = { overSec: 0.2, perCard: 5 } as const;

/** The light that runs along a straight once its last card is down, from its lowest card to its highest. */
function runSpawns(l: Landed, k: number, rng: Rng): ParticleSpawn[] {
  "worklet";
  const R = (a: number, b: number) => a + rng() * (b - a);
  const royal = l.tier === "royal_straight";
  const n = l.cards * RUN.perCard;
  return Array.from({ length: n }, (_, i) => {
    const along = (i + 0.5) / n;
    const up = i % 2 === 0;
    const v = R(30, 80) * (royal ? 1.5 : 1) * k;
    return {
      x: l.x + (along - 0.5) * l.w,
      y: l.y + (up ? -1 : 1) * (l.h / 2 - 2 * k),
      vx: R(10, 50) * k,
      vy: up ? -v : v,
      drag: 0.93,
      delay: along * RUN.overSec,
      life: R(...LIFE.run) * (royal ? 1.3 : 1),
      size: R(1.2, 2.4) * (royal ? 1.3 : 1) * k,
      col: BombFx.sparks[i % 3],
      shape: "ember" as const,
    };
  });
}

/** A bomb's suit pieces and sparks, thrown up and out from under it, and the glints they leave; half as many again off a bomb on a bomb. */
function bombSpawns(l: Landed, k: number, rng: Rng): ParticleSpawn[] {
  "worklet";
  const R = (a: number, b: number) => a + rng() * (b - a);
  const more = l.tier === "bomb_on_bomb" ? 1.5 : 1;
  const out: ParticleSpawn[] = [];
  const pieces = Math.round(BombFx.pieceCount * more);
  for (let i = 0; i < pieces; i++) {
    const a = ((i + 0.2 + 0.6 * rng()) / pieces) * TAU;
    const near = i % BombFx.nearEvery === 0;
    const v = R(300, 560) * k;
    out.push({ x: l.x + Math.cos(a) * l.w * 0.45, y: l.y + Math.sin(a) * l.h * 0.45, vx: Math.cos(a) * v, vy: Math.sin(a) * v * 0.7 - 90 * k, g: 320 * k, drag: 0.945, turn: R(-0.5, 0.5), spin: R(-2.5, 2.5), tumble: R(5, 10), life: R(...BombFx.pieceLifeSec), size: R(...BombFx.pieceSizes) * k, grow: near ? BombFx.nearGrow * k : 0, col: SuitPieces.colours[i % 3], shape: SUITS[i % SUITS.length] });
  }
  for (let i = 0; i < Math.round(BombFx.sparkCount * more); i++) {
    const a = R(0, TAU);
    const v = R(160, 540) * k;
    out.push({ x: l.x + Math.cos(a) * l.w * 0.4, y: l.y + Math.sin(a) * l.h * 0.4, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 120 * k, g: 520 * k, drag: 0.965, life: R(...BombFx.sparkLifeSec), size: BombFx.sparkSizes[i % 3] * k, col: BombFx.sparks[i % 3], shape: "spark" });
  }
  for (let i = 0; i < Math.round(BombFx.emberCount * more); i++) {
    const a = R(0, TAU);
    const v = R(40, 150) * k;
    out.push({ x: l.x + Math.cos(a) * l.w * 0.5, y: l.y + Math.sin(a) * l.h * 0.5, vx: Math.cos(a) * v, vy: Math.sin(a) * v, g: -16 * k, drag: 0.95, life: R(...BombFx.emberLifeSec), size: R(1, 2) * k, col: BombFx.ember, shape: "ember" });
  }
  return out;
}

/** Everything one landing throws, what matters most first: what the cap leaves out is the dust. */
export function landingSpawns(l: Landed, dust: string, k: number, rng: Rng): ParticleSpawn[] {
  "worklet";
  const own = isBombTier(l.tier) ? bombSpawns(l, k, rng) : l.tier === "straight" || l.tier === "royal_straight" ? runSpawns(l, k, rng) : [];
  return [...own, ...dustSpawns(l, dust, k, rng)];
}

/** Specks off the cloth where a dealt card lands, `delay` seconds from now. */
export function dealSpecks(at: { x: number; y: number }, delay: number, dust: string, k: number, rng: Rng): ParticleSpawn[] {
  const R = (a: number, b: number) => a + rng() * (b - a);
  return Array.from({ length: 3 }, (_, i) => {
    const a = R(-0.5, 0.5) + (i % 2 ? Math.PI : 0);
    const v = R(25, 70) * k;
    return { x: at.x + R(-8, 8) * k, y: at.y + R(-6, 6) * k, vx: Math.cos(a) * v, vy: Math.sin(a) * v, drag: 0.92, delay, life: R(...LIFE.speck), size: R(0.6, 1.2) * k, col: dust, alpha: MOTE_ALPHA };
  });
}

/** A won match: suit pieces thrown out from `at` as the frame lands there, and more of them coming down over a room `w` wide. */
export function matchPieces(at: { x: number; y: number }, w: number, k: number, rng: Rng): ParticleSpawn[] {
  const R = (a: number, b: number) => a + rng() * (b - a);
  const { thrown, falling, overSec, size, colours } = SuitPieces;
  const piece = (i: number) => ({ shape: SUITS[i % SUITS.length], col: colours[i % colours.length], turn: R(-0.6, 0.6), tumble: R(4, 9), size: R(size[0], size[1]) * k });
  return [
    ...Array.from({ length: thrown }, (_, i) => {
      const a = ((i + R(0, 0.8)) / thrown) * TAU;
      const v = R(320, 760) * k;
      return { ...piece(i), x: at.x, y: at.y, vx: Math.cos(a) * v, vy: Math.sin(a) * v * 0.7 - 90 * k, g: 260 * k, drag: 0.955, spin: R(-5, 5), life: R(...LIFE.thrown) };
    }),
    ...Array.from({ length: falling }, (_, i) => ({
      ...piece(i + 1), x: R(0, w), y: -20 * k, vx: R(-24, 24) * k, vy: R(120, 240) * k, g: 60 * k, spin: R(-4, 4), delay: 0.25 + (i / falling) * overSec, life: R(...LIFE.falling),
    })),
  ];
}
