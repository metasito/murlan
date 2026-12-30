// The one particle simulation every table moment spawns into, in the window's own points: `k` is the
// table's scale, and a speed or a size below is at scale 1. It draws nothing, and game information never
// passes through it.
//
// JSX-free, runtime imports relative — docs/agents/checks.md, "Node's TypeScript loader".
import { BombFx, JokerFx, RoyalFx, RunFx, SparkFx, SuitPieces, TripleFx } from "../../lib/tokens.ts";
import { dustOf, isBombTier, type ImpactTier } from "../impact.ts";
import type { FlyDirection } from "../seatLayout.ts";
import type { Cue } from "./playShow.ts";
import type { PlayGrade } from "../../lib/playGrade";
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
/** `dust`: a few puffs beside one another, lying along what they came out from under. `grains`: a few bright specks. A suit is a solid piece. */
export type ParticleShape = "dust" | "grains" | (typeof SUITS)[number];
export const SHAPES: readonly ParticleShape[] = ["dust", "grains", ...SUITS];
export const FIRST_SUIT = SHAPES.indexOf(SUITS[0]);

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
  /** A radius. */
  size?: number;
  /** Points a second its radius grows. */
  grow?: number;
  /** Radians, and radians a second. */
  turn?: number;
  spin?: number;
  /** A suit piece's turn on its upright axis, in radians a second. */
  tumble?: number;
  /** `#rrggbb`, of what is not a suit piece: those have their own. */
  col?: string;
  /** A suit piece of gold, not of its suit's enamel. */
  gold?: boolean;
  alpha?: number;
  shape?: ParticleShape;
}

export const PARTICLE_BUDGET = 200;

/** Offsets into one particle's `STRIDE` floats of `Particles.f`; `shape` indexes `SHAPES`, `r`…`a` are 0–1, `life` stands above `max` until its delay is over, and `nth` tells which came first. */
export const P = { x: 0, y: 1, vx: 2, vy: 3, g: 4, drag: 5, life: 6, max: 7, size: 8, grow: 9, turn: 10, spin: 11, shape: 12, r: 13, gr: 14, b: 15, a: 16, tumble: 17, gold: 18, nth: 19 } as const;
export const STRIDE = 20;

/** The live particles are `f`'s first `live × STRIDE` floats, in no particular order. */
export interface Particles {
  live: number;
  /** How many have been spawned. */
  thrown: number;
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
  /** The light along the rim of what is no landing. */
  cue(of: Cue, by: Landed["from"]): void;
}

export function createParticles(budget: number = PARTICLE_BUDGET): Particles {
  return { live: 0, thrown: 0, dropped: 0, cap: budget, f: new Float32Array(budget * STRIDE) };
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
  f[o + P.shape] = SHAPES.indexOf(p.shape ?? "dust");
  f[o + P.r] = r;
  f[o + P.gr] = g;
  f[o + P.b] = b;
  f[o + P.a] = p.alpha ?? 1;
  f[o + P.tumble] = p.tumble ?? 0;
  f[o + P.gold] = p.gold ? 1 : 0;
  f[o + P.nth] = s.thrown++;
  s.live++;
  return true;
}

/** Of the live particles whose shape is from `first` to `last`, the newest `most` stay: the others are spent, so that none comes back into sight once there is room again. */
export function keepNewest(s: Particles, first: number, last: number, most: number): void {
  "worklet";
  const { f } = s;
  const of: number[] = [];
  for (let o = 0; o < s.live * STRIDE; o += STRIDE) if (f[o + P.life] > 0 && f[o + P.shape] >= first && f[o + P.shape] <= last) of.push(o);
  if (of.length <= most) return;
  of.sort((a, b) => f[b + P.nth] - f[a + P.nth]);
  for (const o of of.slice(most)) f[o + P.life] = 0;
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

/** The particle at float offset `o`: unseen until its delay is over, then its fade over its last two thirds, times its own alpha. A suit piece never fades: it is solid, and goes by getting smaller (`layout`). */
export function alpha(f: Float32Array, o: number): number {
  "worklet";
  const left = f[o + P.life] / f[o + P.max];
  if (left > 1) return 0;
  return (f[o + P.shape] >= FIRST_SUIT ? 1 : Math.min(1, left * 1.5)) * f[o + P.a];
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
  grade: PlayGrade;
  cards: number;
  x: number;
  y: number;
  w: number;
  h: number;
  from: FlyDirection;
  crowned: FlyDirection | null;
  /** Where the table's rim lies, null where none of it is to be lit. */
  rim: { x: number; y: number; w: number } | null;
}

/** How long each kind lives, in seconds, from and to. */
const LIFE = { puff: [0.4, 0.65], thrown: [1.1, 1.8], falling: [1.5, 2.1] } as const;
/** How dense a puff is, off a card laid down and off a bomb. */
const PUFF_ALPHA = [0.3, 0.46] as const;
/** The dust: how many clouds, each wide enough to lie over the ones beside it. */
const CLOUDS = { least: 6, more: 8, size: [40, 66], grow: 58, lean: 0.5, strength: [0.6, 1.15] } as const;
/** The grains that the light catches in the dust: from this force on, and how many clusters more at the full. */
const GRAINS = { from: 0.1, more: 8, alpha: 0.9, size: [28, 38], grow: 34, lifeSec: [0.45, 0.9] } as const;

/** What a play raises off the cloth, out from under its cards on every side: `dust` is the cloth's own colour, lighter, and every second cluster of grains is gold in the lamps' light. */
function dustSpawns(l: Landed, dust: string, k: number, rng: Rng): ParticleSpawn[] {
  "worklet";
  const R = (a: number, b: number) => a + rng() * (b - a);
  const force = dustOf(l.tier, l.grade.height);
  const out: ParticleSpawn[] = [];
  const clouds = Math.round(CLOUDS.least + CLOUDS.more * force * force);
  const grains = Math.round(GRAINS.more * Math.max(0, force - GRAINS.from));
  const round = 2 * (l.w + l.h);
  // Evenly along the cards' own edge, each turned to face away from the side it leaves.
  const leaves = (share: number) => {
    const at = (share - Math.floor(share)) * round;
    if (at < l.w) return { x: at - l.w / 2, y: -l.h / 2, turn: -Math.PI / 2 };
    if (at < l.w + l.h) return { x: l.w / 2, y: at - l.w - l.h / 2, turn: 0 };
    if (at < 2 * l.w + l.h) return { x: l.w / 2 - (at - l.w - l.h), y: l.h / 2, turn: Math.PI / 2 };
    return { x: -l.w / 2, y: l.h / 2 - (at - 2 * l.w - l.h), turn: Math.PI };
  };
  const first = rng();
  for (let i = 0; i < clouds + grains; i++) {
    const cloud = i < clouds;
    const from = leaves(first + (cloud ? (i + 0.15 + 0.7 * rng()) / clouds : (i - clouds + 0.2 + 0.6 * rng()) / grains));
    const far = Math.hypot(from.x, from.y);
    const [c, s] = [from.x / far, from.y / far];
    if (cloud) {
      const v = R(55, 95) * (0.3 + 1.3 * force) * k;
      const under = R(1, 8) * k;
      const turn = from.turn + R(-CLOUDS.lean, CLOUDS.lean) + (rng() < 0.5 ? Math.PI : 0);
      out.push({ x: l.x + from.x - under * c, y: l.y + from.y - under * s, vx: c * v, vy: s * v, drag: 0.9, turn, life: R(...LIFE.puff) * (0.8 + 0.5 * force), size: R(...CLOUDS.size) * (0.85 + 0.35 * force) * k, grow: CLOUDS.grow * force * k, col: dust, alpha: (PUFF_ALPHA[0] + (PUFF_ALPHA[1] - PUFF_ALPHA[0]) * force) * R(...CLOUDS.strength), shape: "dust" });
    } else {
      const v = R(110, 260) * (0.3 + force) * k;
      out.push({ x: l.x + from.x, y: l.y + from.y, vx: c * v, vy: s * v, drag: 0.92, turn: from.turn, life: R(...GRAINS.lifeSec), size: R(...GRAINS.size) * k, grow: GRAINS.grow * k, col: (i - clouds) % 2 === 0 ? SparkFx.colour : dust, alpha: GRAINS.alpha, shape: "grains" });
    }
  }
  return out;
}

/** A bomb's suit pieces, thrown up and out from its edge, where the first frame already shows them; half as many again off a bomb on a bomb. */
function bombSpawns(l: Landed, k: number, rng: Rng): ParticleSpawn[] {
  "worklet";
  const R = (a: number, b: number) => a + rng() * (b - a);
  const more = l.tier === "bomb_on_bomb" ? 1.5 : 1;
  const out: ParticleSpawn[] = [];
  const pieces = Math.round(BombFx.pieceCount * more);
  for (let i = 0; i < pieces; i++) {
    const a = ((i + 0.2 + 0.6 * rng()) / pieces) * TAU;
    const near = i % BombFx.nearEvery === 0;
    const size = near ? BombFx.nearSizes : BombFx.pieceSizes;
    const v = R(300, 560) * k;
    out.push({ x: l.x + Math.cos(a) * l.w * 0.52, y: l.y + Math.sin(a) * l.h * 0.52, vx: Math.cos(a) * v, vy: Math.sin(a) * v * 0.7 - 90 * k, g: 320 * k, drag: 0.945, turn: R(-0.5, 0.5), spin: R(-2.5, 2.5), tumble: R(5, 10), life: R(...BombFx.pieceLifeSec), size: R(size[0], size[1]) * k, gold: i % 3 === 2, shape: SUITS[i % SUITS.length] });
  }
  return out;
}

/** A royal straight's pieces, all of its own suit: they spring up out of the cards and are slow to fall, more of them and larger off a longer one. */
function royalSpawns(l: Landed, suit: (typeof SUITS)[number], k: number, rng: Rng): ParticleSpawn[] {
  "worklet";
  const R = (a: number, b: number) => a + rng() * (b - a);
  const { least, perCard, most, sizes, larger, lifeSec } = RoyalFx;
  const pieces = Math.min(most, Math.round(least + perCard * l.cards));
  const size = 1 + larger * Math.max(0, l.cards - 5);
  const out: ParticleSpawn[] = [];
  for (let i = 0; i < pieces; i++) {
    const across = (i + rng()) / pieces - 0.5;
    out.push({ x: l.x + across * l.w * 0.9, y: l.y - l.h * R(0.1, 0.5), vx: across * R(420, 760) * k, vy: -R(260, 520) * k, g: 420 * k, drag: 0.965, turn: R(-0.5, 0.5), spin: R(-2, 2), tumble: R(5, 10), life: R(lifeSec[0], lifeSec[1]), size: R(sizes[0], sizes[1]) * size * k, gold: i % 3 === 2, shape: suit });
  }
  return out;
}

/** The few small pieces that a Joker knocks loose, red and gold, and three of a kind, of every suit. */
function looseSpawns(l: Landed, k: number, rng: Rng): ParticleSpawn[] {
  "worklet";
  const joker = l.grade.height === 3 && (l.tier === "single" || l.tier === "pair");
  if (!joker && l.tier !== "triple") return [];
  const R = (a: number, b: number) => a + rng() * (b - a);
  const { pieceCount, sizes, lifeSec, speed, from } = joker ? JokerFx : TripleFx;
  const out: ParticleSpawn[] = [];
  for (let i = 0; i < pieceCount; i++) {
    const a = ((i + 0.2 + 0.6 * rng()) / pieceCount) * TAU;
    const v = R(speed[0], speed[1]) * k;
    const shape = joker ? (i % 2 === 0 ? "diamonds" : "hearts") : SUITS[i % SUITS.length];
    out.push({ x: l.x + Math.cos(a) * l.w * from, y: l.y + Math.sin(a) * l.h * from, vx: Math.cos(a) * v, vy: Math.sin(a) * v * 0.7 - 70 * k, g: 320 * k, drag: 0.945, turn: R(-0.5, 0.5), spin: R(-2.5, 2.5), tumble: R(5, 9), life: R(lifeSec[0], lifeSec[1]), size: R(sizes[0], sizes[1]) * k, gold: l.grade.height >= 2 && i % 3 === 1, shape });
  }
  return out;
}

/** What a run shakes loose along its edges once its last card is down, from its lowest card to its highest: the longer, the more. */
function runSpawns(l: Landed, k: number, rng: Rng): ParticleSpawn[] {
  "worklet";
  if (l.tier !== "straight") return [];
  const R = (a: number, b: number) => a + rng() * (b - a);
  const { cardsEach, overSec, sizes, grow, lifeSec, colour } = RunFx;
  const n = Math.ceil(l.cards / cardsEach);
  const out: ParticleSpawn[] = [];
  for (let i = 0; i < n; i++) {
    const along = (i + 0.5) / n;
    const up = i % 2 === 0 ? -1 : 1;
    out.push({ x: l.x + (along - 0.5) * l.w, y: l.y + up * (l.h / 2 - 2 * k), vx: R(20, 80) * k, vy: up * R(70, 170) * k, drag: 0.93, delay: along * overSec, life: R(lifeSec[0], lifeSec[1]), size: R(sizes[0], sizes[1]) * k, grow: grow * k, turn: (up * Math.PI) / 2, col: colour, alpha: 0.9, shape: "grains" });
  }
  return out;
}

/** The gold sparks that fly out from under a bomb, a royal straight and a Joker, ahead of their pieces. */
function sparkSpawns(l: Landed, k: number, rng: Rng): ParticleSpawn[] {
  "worklet";
  const R = (a: number, b: number) => a + rng() * (b - a);
  const { bomb, bombOnBomb, royal, joker, sizes, grow, lifeSec, speed, colour } = SparkFx;
  const n = l.tier === "bomb_on_bomb" ? bombOnBomb : l.tier === "bomb" ? bomb : l.grade.suit ? royal : l.grade.height === 3 && (l.tier === "single" || l.tier === "pair") ? joker : 0;
  return Array.from({ length: n }, (_, i) => {
    const a = ((i + rng()) / n) * TAU;
    const v = R(speed[0], speed[1]) * k;
    return { x: l.x + Math.cos(a) * l.w * 0.5, y: l.y + Math.sin(a) * l.h * 0.5, vx: Math.cos(a) * v, vy: Math.sin(a) * v * 0.7 - 60 * k, g: 180 * k, drag: 0.94, turn: a, life: R(lifeSec[0], lifeSec[1]), size: R(sizes[0], sizes[1]) * k, grow: grow * k, col: colour, shape: "grains" as const };
  });
}

/** Everything one landing throws, what matters most first: what the cap leaves out is the dust. */
export function landingSpawns(l: Landed, dust: string, k: number, rng: Rng): ParticleSpawn[] {
  "worklet";
  return [...(isBombTier(l.tier) ? bombSpawns(l, k, rng) : l.grade.suit ? royalSpawns(l, l.grade.suit, k, rng) : looseSpawns(l, k, rng)), ...sparkSpawns(l, k, rng), ...runSpawns(l, k, rng), ...dustSpawns(l, dust, k, rng)];
}

/** A won match: suit pieces thrown out from `at` as the frame lands there, and more of them coming down over a room `w` wide. */
export function matchPieces(at: { x: number; y: number }, w: number, k: number, rng: Rng): ParticleSpawn[] {
  const R = (a: number, b: number) => a + rng() * (b - a);
  const { thrown, falling, overSec, size } = SuitPieces;
  const piece = (i: number) => ({ shape: SUITS[i % SUITS.length], gold: i % 3 === 0, turn: R(-0.6, 0.6), tumble: R(4, 9), size: R(size[0], size[1]) * k });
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
