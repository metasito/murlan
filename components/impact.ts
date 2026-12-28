// The impact a landing earns: its tier, the table's shake, a royal straight's suit, a play's word and
// the landed group's wobble.
//
// JSX-free, runtime imports relative — docs/agents/checks.md, "Node's TypeScript loader".

import type { Combination } from "@/lib/game/gameEngine";
import { LANDING_PULSES } from "../lib/device/moments.ts";
import type { PlayHeight } from "../lib/playGrade";
import { Motion } from "../lib/tokens.ts";

// ─── Flight and impact timing ─────────────────────────────────────────────────
//
// A played combination flies from its seat to the pile before it arrives. Sound,
// haptics and the table's dip are the *impact*, so they belong at the
// moment the card lands — firing them at launch puts the bang a third of a
// second before the thing that caused it.
//
// PileLayer (components/table/pile.tsx) owns the animation; these are the numbers both it
// and the table's feedback read, so the two cannot drift apart.

/** The mockup's `landWobble` (#1242), off the Motion scale: its sine rates are set against this span. */
export const LAND_WOBBLE_MS = 400;

/**
 * Its scale and rotation in degrees, `k` of the way through. Both are at rest at 0 and at 1, so
 * reduced motion needs only `k` held at 0.
 */
export function landWobble(k: number): { scale: number; rotate: number } {
  "worklet";
  const t = (k * LAND_WOBBLE_MS) / 1000;
  return {
    scale: 1 + 0.035 * Math.sin(50.8 * t) * Math.pow(1 - k, 3),
    rotate: 0.6 * Math.sin(40.8 * t) * Math.pow(1 - k, 2),
  };
}

// ─── What a landing earns ───────────────────────────────────────────────────

/** A play's own rung: what it is, and a bomb thrown on a bomb one past a bomb. */
export type PlayForce = Combination["type"] | "bomb_on_bomb";
export type ImpactTier = PlayForce | "roundWon" | "matchWon";

interface Impact {
  /** How far the table drops, is thrown sideways and turns, in points and degrees at scale 1, and how much nearer it jumps. */
  dip: number;
  sway: number;
  turn: number;
  punch: number;
  /** How long the table takes to come to rest from its last strike. */
  ms: number;
  /** How much dust, how fast and how far. */
  dust: number;
  /** How far the play beneath is knocked past its own place, 1 the whole way. */
  knock: number;
}

/** One ladder of force: each rung is plainly stronger than the last, and a bomb outranks the round or match it closes, being the surprise (#101). */
const LADDER: Record<ImpactTier, Impact> = {
  single: { dip: 1, sway: 0, turn: 0, punch: 0, ms: 200, dust: 0.12, knock: 0 },
  pair: { dip: 2, sway: 0.4, turn: 0, punch: 0, ms: 220, dust: 0.42, knock: 0.15 },
  triple: { dip: 3.6, sway: 1.8, turn: 0.06, punch: 0.003, ms: 280, dust: 0.8, knock: 0.35 },
  straight: { dip: 3.8, sway: 2.4, turn: 0.08, punch: 0.003, ms: 300, dust: 0.8, knock: 0.35 },
  royal_straight: { dip: 5.4, sway: 5, turn: 0.25, punch: 0.008, ms: 440, dust: 0.92, knock: 0.7 },
  roundWon: { dip: 4, sway: 4, turn: 0.2, punch: 0.004, ms: 360, dust: 0.62, knock: 0.2 },
  matchWon: { dip: 5, sway: 5.5, turn: 0.3, punch: 0.007, ms: 440, dust: 0.8, knock: 0.45 },
  bomb: { dip: 7, sway: 9, turn: 0.5, punch: 0.012, ms: 500, dust: 1, knock: 1 },
  bomb_on_bomb: { dip: 9, sway: 13, turn: 0.8, punch: 0.018, ms: 620, dust: 1, knock: 1 },
};

/** How high a play's cards are thrown, 1 the plain throw; past `SLAM_FROM` they come down harder than they went up (`flightPose`). */
const THROW_HEIGHT: Record<PlayForce, number> = { single: 1, pair: 1.15, triple: 1.4, straight: 1.4, royal_straight: 1.7, bomb: 2.1, bomb_on_bomb: 2.4 };

/** What a high play of a kind reaches for, and the share of the way there by its `PlayHeight`: an ace falls as hard as a pair, a Joker nearly as three. */
const RAISED: Partial<Record<ImpactTier, { to: PlayForce; share: readonly [number, number, number, number] }>> = {
  single: { to: "triple", share: [0, 0.25, 0.55, 0.95] },
  pair: { to: "straight", share: [0, 0.25, 0.5, 0.9] },
  triple: { to: "royal_straight", share: [0, 0.15, 0.35, 0.35] },
  straight: { to: "royal_straight", share: [0, 0, 0.38, 0.72] },
};

/** What a landing earns: its kind's rung, raised by how high it stands in its kind. */
function impactOf(tier: ImpactTier, height: PlayHeight): Impact {
  "worklet";
  const own = LADDER[tier];
  const raise = RAISED[tier];
  const by = raise ? raise.share[height] : 0;
  if (!raise || by === 0) return own;
  const over = LADDER[raise.to];
  const up = (key: keyof Impact) => own[key] + (over[key] - own[key]) * by;
  return { dip: up("dip"), sway: up("sway"), turn: up("turn"), punch: up("punch"), ms: Math.round(up("ms")), dust: up("dust"), knock: up("knock") };
}

export function throwHeight(force: PlayForce, height: PlayHeight = 0): number {
  const own = THROW_HEIGHT[force];
  const raise = RAISED[force];
  return raise ? own + (THROW_HEIGHT[raise.to] - own) * raise.share[height] : own;
}

/** The rung a played combination's own shape lands at, thrown over a bomb or not. */
export function playForce(comboType: Combination["type"], overBomb = false): PlayForce {
  return comboType === "bomb" && overBomb ? "bomb_on_bomb" : comboType;
}

export function isBombTier(tier: ImpactTier): boolean {
  "worklet";
  return tier === "bomb" || tier === "bomb_on_bomb";
}

/** The plays a table stops for: the cloth darkens under their fall and their name is stamped on them. */
export function isGrandTier(tier: ImpactTier): boolean {
  "worklet";
  return isBombTier(tier) || tier === "royal_straight";
}

/** The tier one landing falls at, once whatever it closed is folded in: one landing fires one tier. */
export function landingTier(input: {
  force: PlayForce;
  roundOver: boolean;
  matchOver: boolean;
  /** The viewer won what this landing closes: the match when `matchOver`, else the round. A pending outcome is not a win. */
  viewerWon: boolean;
}): ImpactTier {
  if (isGrandTier(input.force) || !input.roundOver || !input.viewerWon) return input.force;
  return input.matchOver ? "matchWon" : "roundWon";
}

/** Whose lamp a landing lights and as what: a round that ends lights whoever has won it, unless the table stopped for the play. */
export function litBy<Side>(l: { tier: ImpactTier; from: Side; crowned: Side | null }): { tier: ImpactTier; by: Side } {
  "worklet";
  return l.crowned === null || isGrandTier(l.tier) ? { tier: l.tier, by: l.from } : { tier: "roundWon", by: l.crowned };
}

interface TableShake { x: number; y: number; rot: number; scale: number }

/**
 * When the table is struck, and how hard: once at contact, and by a bomb with each of its pulses, the first, its boom's, the hardest,
 * so what is seen, heard and felt is one blow.
 */
const ONE_STRIKE = [{ at: 0, share: 1 }];
const STRIKE_SHARE = { rigid: 1, heavy: 1, medium: 0.5, light: 0.4 };
const BOMB_STRIKES = LANDING_PULSES.bomb.map((p) => ({ at: p.offsetMs, share: STRIKE_SHARE[p.strength] }));

function strikesOf(tier: ImpactTier): readonly { at: number; share: number }[] {
  "worklet";
  return isBombTier(tier) ? BOMB_STRIKES : ONE_STRIKE;
}

/** How much of its sideways sway a table in a window so wide keeps: a small phone's names stand close to its edges. */
export const swayShare = (windowW: number): number => (windowW < SMALL_W ? 0.4 : 1);
const SMALL_W = 700;

/** How long a tier's table takes to rest; none where the player asked for less motion or no shake. */
export function shakeMs(tier: ImpactTier, reduceMotion: boolean, shakeOff: boolean, height: PlayHeight = 0): number {
  "worklet";
  const strikes = strikesOf(tier);
  return reduceMotion || shakeOff ? 0 : strikes[strikes.length - 1].at + impactOf(tier, height).ms;
}

/** Where the table stands `elapsedMs` after a landing, at scale 1: swinging back to rest from each strike. */
export function tableShake(elapsedMs: number, tier: ImpactTier, height: PlayHeight = 0): TableShake {
  "worklet";
  const { dip, sway, turn, punch, ms } = impactOf(tier, height);
  let [x, y, rot, near] = [0, 0, 0, 0];
  for (const { at, share } of strikesOf(tier)) {
    const since = elapsedMs - at;
    if (since < 0 || since >= ms) continue;
    const left = share * Math.pow(1 - since / ms, 2);
    const t = since / 1000;
    x -= sway * left * Math.cos(46 * t);
    y += dip * left * Math.cos(34 * t);
    rot += turn * left * Math.cos(40 * t);
    near += punch * left;
  }
  return { x, y, rot, scale: 1 + near };
}

const { sign: SIGN, word: WORD } = Motion.landing;

const soft = (share: number): number => {
  "worklet";
  const k = Math.min(1, Math.max(0, share));
  return k * k * (3 - 2 * k);
};
/** How far the table's carved sign has turned into a royal straight's own suit `ms` before its contact, under 0: all the way, while the lamps are down. */
export function signTurns(ms: number): number {
  "worklet";
  return soft(1 + ms / SIGN.before);
}
/** How long the sign's way back is, and how much of the suit is left `ms` after its straight has left the pile. */
export const SIGN_BACK_MS = SIGN.stays + SIGN.back;
export function signLeft(ms: number): number {
  "worklet";
  return soft((SIGN_BACK_MS - ms) / SIGN.back);
}

/** How strongly a landing raises the cloth's dust, 1 the most. */
export function dustOf(tier: ImpactTier, height: PlayHeight = 0): number {
  "worklet";
  return impactOf(tier, height).dust;
}

export function knockOf(tier: ImpactTier, height: PlayHeight = 0): number {
  "worklet";
  return impactOf(tier, height).knock;
}

/** A moulded word `t` ms after it began to fall: down onto its place, and ringing there a moment. */
export function stampedWord(t: number): { opacity: number; scale: number } {
  "worklet";
  if (t <= 0) return { opacity: 0, scale: 1 };
  const opacity = Math.min(1, t / WORD.in);
  if (t < WORD.stamp) return { opacity, scale: 1.3 - 0.3 * Math.pow(t / WORD.stamp, 2) };
  const rung = (t - WORD.stamp) / 1000;
  return { opacity, scale: 1 - 0.05 * Math.exp(-11 * rung) * Math.cos(28 * rung) };
}

/** How far off level a play's word lies, in degrees, how much farther aslant it falls, and how far it springs past its lean and its size. */
const LEAN = { rest: -2.2, falls: -5, springs: 3, grows: 0.09 };

/** A grand play's word `elapsedMs` after its landing: stamped down onto the cloth, where it springs a moment and lies a little aslant, held, and gone. `still` leaves only the fades. */
export function playWordPose(elapsedMs: number, still: boolean): { opacity: number; scale: number; turn: number } {
  "worklet";
  const t = elapsedMs;
  if (t <= 0 || t >= WORD.end) return { opacity: 0, scale: 1, turn: LEAN.rest };
  const opacity = Math.min(1, t / WORD.in, (WORD.end - t) / WORD.out);
  if (still) return { opacity, scale: 1, turn: LEAN.rest };
  if (t < WORD.stamp) return { opacity, scale: 1.4 - 0.4 * Math.pow(t / WORD.stamp, 2), turn: LEAN.rest + LEAN.falls * (1 - t / WORD.stamp) };
  const rung = (t - WORD.stamp) / 1000;
  const spring = Math.exp(-10 * rung) * Math.sin(26 * rung);
  return { opacity, scale: 1 - LEAN.grows * spring, turn: LEAN.rest + LEAN.springs * spring };
}
