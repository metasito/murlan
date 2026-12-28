import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { alpha, createParticles, landingSpawns, LATE, matchPieces, P, pace, PARTICLE_BUDGET, rgb, rimSpawns, spawn, step, STRIDE, type Landed, type Particles } from "../../components/table/particles.ts";
import { RimLight, SuitPieces } from "../../lib/tokens.ts";
import type { ImpactTier } from "../../components/impact.ts";
import { mulberry32 } from "../support/game.ts";

const DT = 1 / 60;
const DUST = "#C4E8CE";
const landed = (tier: ImpactTier, cards = 2): Landed => ({ tier, grade: { height: 0, run: 0, cards, suit: null }, cards, x: 422, y: 175, w: 60 + 30 * (cards - 1), h: 88, from: "left", crowned: null, rim: { x: 138, y: 60, w: 576 } });
const thrown = (tier: ImpactTier, cards?: number, seed = 1) => landingSpawns(landed(tier, cards), DUST, 1, mulberry32(seed));

function trace(seed: number): number[] {
  const s = createParticles();
  for (const p of thrown("bomb", 4, seed)) spawn(s, p);
  const out: number[] = [];
  for (let k = 0; k < 90; k++) {
    step(s, DT);
    out.push(s.live, ...s.f.slice(0, s.live * STRIDE));
  }
  return out;
}

const near = (s: Particles, field: keyof typeof P, want: number) => assert.ok(Math.abs(s.f[P[field]] - want) < 1e-4, `${field} ${s.f[P[field]]}, want ${want}`);

describe("the particle simulation", () => {
  test("one step integrates drag per 60 fps frame, then gravity, then position, growth and turn", () => {
    const s = createParticles();
    spawn(s, { x: 10, y: 20, vx: 30, vy: -40, g: -6, drag: 0.92, life: 1, size: 5, grow: 10, turn: 1, spin: -2 });
    step(s, 0.1);
    // 0.92^6 = 0.6063550...
    near(s, "vx", 18.190651);
    near(s, "vy", -24.854202);
    near(s, "x", 11.819065);
    near(s, "y", 17.51458);
    near(s, "size", 6);
    near(s, "turn", 0.8);
    near(s, "life", 0.9);
    assert.equal(alpha(s.f, 0), 1);
    step(s, 0.4);
    assert.ok(Math.abs(alpha(s.f, 0) - 0.75) < 1e-6, "the fade is life / max × 1.5");
  });

  test("a delayed one is unseen and stands still until its delay is over, then lives its whole life", () => {
    const s = createParticles();
    spawn(s, { x: 10, y: 20, vx: 100, life: 0.5, delay: 0.3 });
    step(s, 0.1);
    assert.equal(alpha(s.f, 0), 0);
    near(s, "x", 10);
    step(s, 0.1);
    step(s, 0.15);
    assert.ok(alpha(s.f, 0) > 0);
    assert.ok(s.f[P.x] > 10);
    step(s, 0.4);
    assert.equal(s.live, 1);
    step(s, 0.1);
    assert.equal(s.live, 0);
  });

  test("it carries its own alpha", () => {
    assert.deepEqual(rgb("#ffe2a8"), [1, 0xe2 / 255, 0xa8 / 255]);
    const s = createParticles();
    spawn(s, { x: 0, y: 0, life: 1, alpha: 0.1 });
    assert.ok(Math.abs(alpha(s.f, 0) - 0.1) < 1e-6);
  });

  test("over the budget a spawn is dropped and counted, evicting nothing and never growing the pool", () => {
    const s = createParticles();
    const size = s.f.length;
    for (let i = 0; i < PARTICLE_BUDGET + 50; i++) spawn(s, { x: i, y: 0, life: 1 });
    assert.equal(s.live, PARTICLE_BUDGET);
    assert.equal(s.dropped, 50);
    assert.equal(s.f.length, size);
    const xs = Array.from({ length: s.live }, (_, i) => s.f[i * STRIDE + P.x]);
    assert.deepEqual(xs, Array.from({ length: PARTICLE_BUDGET }, (_, i) => i));
  });

  test("late frames bring the cap down step by step to its floor; frames on time never do", () => {
    const s = createParticles();
    let late = 0;
    for (let i = 0; i < 500; i++) late = pace(s, late, 17);
    assert.equal(s.cap, PARTICLE_BUDGET);
    for (let i = 0; i < LATE.frames; i++) late = pace(s, late, 40);
    assert.equal(s.cap, Math.floor(PARTICLE_BUDGET * LATE.keep));
    for (let i = 0; i < 100; i++) late = pace(s, late, 40);
    assert.equal(s.cap, LATE.least);
  });

  test("the same seed gives the same trace, and another seed another", () => {
    assert.deepEqual(trace(1258), trace(1258));
    assert.notDeepEqual(trace(1258), trace(1259));
  });
});

describe("what a landing throws", () => {
  test("a stronger play raises more", () => {
    const counts = (["single", "pair", "triple"] as const).map((t) => thrown(t).length);
    assert.ok(counts[0] < counts[1] && counts[1] < counts[2], String(counts));
    assert.ok(thrown("straight", 5).length < thrown("bomb", 4).length);
    assert.ok(thrown("bomb", 4).length < thrown("bomb_on_bomb", 4).length);
  });

  test("dust leaves from the cards' own edge, outward, in the cloth's colour", () => {
    const l = landed("pair");
    for (const p of thrown("pair")) {
      assert.equal(p.col, DUST);
      const out = (p.x - l.x) * p.vx! + (p.y - l.y) * p.vy!;
      assert.ok(out > 0, "thrown inward");
      const inX = Math.abs(p.x - l.x) / (l.w / 2);
      const inY = Math.abs(p.y - l.y) / (l.h / 2);
      assert.ok(Math.max(inX, inY) > 0.8 && Math.max(inX, inY) < 1.01, `from ${inX}, ${inY} of the cards`);
    }
  });

  test("a bomb throws all four suits, before its dust, so what a tired phone leaves out is the dust", () => {
    const all = thrown("bomb", 4);
    const suits = new Set(all.map((p) => p.shape).filter((shape) => ["spades", "hearts", "clubs", "diamonds"].includes(shape!)));
    assert.equal(suits.size, 4);
    const firstDust = all.findIndex((p) => p.col === DUST);
    assert.ok(all.slice(firstDust).every((p) => p.col === DUST));
  });

  test("a straight's light walks along the rim with its cards and not again when the last is down", () => {
    const run = { ...landed("straight", 5), rim: { x: 134, y: 74, w: 584, h: 400 } };
    assert.equal(rimSpawns(run, false).length, 0);
    const walked = rimSpawns(run, false, 240);
    assert.ok(walked.length > 10 && Math.max(...walked.map((p) => p.delay!)) > 0.4);
    assert.equal(rimSpawns({ ...run, tier: "bomb" }, false, 240).length, 0);
    assert.ok(rimSpawns({ ...run, tier: "bomb" }, false).length > 10);
  });

  test("only a Joker throws pieces of all the single cards, a few of them and all red or gold", () => {
    const pieces = (height: 0 | 1 | 2 | 3) => landingSpawns({ ...landed("single", 1), grade: { height, run: 0, cards: 1, suit: null } }, DUST, 1, mulberry32(4)).filter((p) => p.shape !== "soft" && p.shape !== "glint");
    for (const height of [0, 1, 2] as const) assert.equal(pieces(height).length, 0);
    assert.ok(pieces(3).length >= 4 && pieces(3).length <= 8);
    assert.ok(pieces(3).every((p) => p.shape === "hearts" || p.shape === "diamonds"));
  });

  test("the fullest moment fits the budget", () => {
    for (const all of [thrown("bomb_on_bomb", 4), matchPieces({ x: 200, y: 180 }, 844, 1, mulberry32(3))]) assert.ok(all.length <= PARTICLE_BUDGET, String(all.length));
  });
});

test("a high play's light runs along the rim from its thrower, half as many lengths of it on a phone that runs late, and none for whom it troubles", () => {
  const of = (l: Landed, few = false) => landingSpawns(l, DUST, 1, mulberry32(1), few).filter((p) => p.shape === "glint");
  const joker: Landed = { ...landed("single", 1), grade: { height: 3, run: 0, cards: 1, suit: null } };
  const all = of(joker);
  assert.ok(all.length > 25 && of(joker, true).length <= all.length / 2 + 1);
  assert.ok(all.every((p) => p.x >= 138 && p.x <= 714 && p.y >= 60));
  const first = all.reduce((a, b) => (b.delay! < a.delay! ? b : a));
  assert.ok(first.x < 160, "it sets out beside the player on the left");
  assert.equal(of({ ...joker, rim: null }).length, 0);
  assert.equal(of(landed("single", 1)).length, 0);
});

test("a won match throws its pieces from the winner's frame, then rains the rest from over the window, across all of it", () => {
  const all = matchPieces({ x: 200, y: 180 }, 844, 1, mulberry32(2));
  const out = all.slice(0, SuitPieces.thrown);
  const rain = all.slice(SuitPieces.thrown);
  assert.ok(out.every((p) => p.x === 200 && p.y === 180 && p.delay === undefined));
  assert.equal(rain.length, SuitPieces.falling);
  assert.ok(rain.every((p) => p.y < 0 && p.vy! > 0 && p.delay! > 0));
  assert.ok(Math.min(...rain.map((p) => p.x)) < 150 && Math.max(...rain.map((p) => p.x)) > 694);
});

test("a royal straight throws pieces of its own suit and gold, more and larger off a longer one, and a plain straight none", () => {
  const off = (cards: number, suit: "hearts" | null) =>
    landingSpawns({ ...landed(suit ? "royal_straight" : "straight", cards), grade: { height: 1, run: 1, cards, suit } }, DUST, 1, mulberry32(1)).filter((p) => p.shape === "hearts");
  const [short, long] = [off(5, "hearts"), off(12, "hearts")];
  assert.ok(short.length >= 12 && long.length > short.length);
  const mean = (of: typeof short) => of.reduce((sum, p) => sum + (p.size ?? 0), 0) / of.length;
  assert.ok(mean(long) > mean(short));
  assert.equal(new Set(short.map((p) => p.gold)).size, 2);
  assert.equal(off(12, null).length, 0);
  assert.ok(landingSpawns({ ...landed("royal_straight", 13), grade: { height: 3, run: 3, cards: 13, suit: "hearts" } }, DUST, 1, mulberry32(2)).length <= PARTICLE_BUDGET);
});

test("a round that ends sends its gold along the rim from whoever has won it, but a bomb that ends it keeps its own light", () => {
  const rim = (l: Partial<Landed>) => landingSpawns({ ...landed("single"), ...l }, "#fff", 1, () => 0.5).filter((s) => s.shape === "glint");
  const first = (l: Partial<Landed>) => rim(l).reduce((a, b) => ((b.delay ?? 0) < (a.delay ?? 0) ? b : a));
  assert.equal(rim({ tier: "single" }).length, 0);
  assert.ok(rim({ tier: "single", crowned: "right" }).every((s) => s.col === RimLight.gold));
  assert.ok(first({ tier: "single", crowned: "right" }).x > first({ tier: "single", crowned: "left" }).x);
  assert.deepEqual(rim({ tier: "bomb", crowned: "right" }), rim({ tier: "bomb" }));
});
