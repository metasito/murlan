// The impact a landing earns: its tier, the table's shake, the light out of the carved suit, a bomb's word and
// the landed group's wobble.
//
// JSX-free, runtime imports relative — docs/agents/checks.md, "Node's TypeScript loader".

import type { Combination } from "@/lib/game/gameEngine";
import { LANDING_PULSES } from "../lib/device/moments.ts";
import type { PlayHeight, RunGrade } from "../lib/playGrade";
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
  /** The carved suit's light at contact. */
  light: number;
  /** How far the play beneath is knocked past its own place, 1 the whole way. */
  knock: number;
}

/** One ladder of force: each rung is plainly stronger than the last, and a bomb outranks the round or match it closes, being the surprise (#101). */
const LADDER: Record<ImpactTier, Impact> = {
  single: { dip: 1.2, sway: 0, turn: 0, punch: 0, ms: 200, dust: 0.3, light: 0.22, knock: 0 },
  pair: { dip: 1.9, sway: 0, turn: 0, punch: 0, ms: 200, dust: 0.42, light: 0.32, knock: 0.1 },
  triple: { dip: 2.7, sway: 0.8, turn: 0, punch: 0, ms: 220, dust: 0.55, light: 0.45, knock: 0.2 },
  straight: { dip: 3, sway: 1.4, turn: 0, punch: 0, ms: 240, dust: 0.62, light: 0.55, knock: 0.2 },
  royal_straight: { dip: 5, sway: 4, turn: 0.2, punch: 0.007, ms: 420, dust: 0.62, light: 0.9, knock: 0.6 },
  roundWon: { dip: 4, sway: 4, turn: 0.2, punch: 0.004, ms: 360, dust: 0.62, light: 0.75, knock: 0.2 },
  matchWon: { dip: 5, sway: 5.5, turn: 0.3, punch: 0.007, ms: 440, dust: 0.8, light: 0.8, knock: 0.45 },
  bomb: { dip: 7, sway: 9, turn: 0.5, punch: 0.012, ms: 500, dust: 1, light: 0.95, knock: 1 },
  bomb_on_bomb: { dip: 9, sway: 13, turn: 0.8, punch: 0.018, ms: 620, dust: 1, light: 1, knock: 1 },
};

/** How high a play's cards are thrown, 1 the plain throw; past `SLAM_FROM` they come down harder than they went up (`flightPose`). */
const THROW_HEIGHT: Record<PlayForce, number> = { single: 1, pair: 1.12, triple: 1.25, straight: 1.25, royal_straight: 1.6, bomb: 2.1, bomb_on_bomb: 2.4 };

/** What a high play of a kind reaches for, and the share of the way there by its `PlayHeight`: an ace falls as hard as a pair, a Joker nearly as three. */
const RAISED: Partial<Record<ImpactTier, { to: PlayForce; share: readonly [number, number, number, number] }>> = {
  single: { to: "triple", share: [0, 0.25, 0.5, 0.9] },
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
  return { dip: up("dip"), sway: up("sway"), turn: up("turn"), punch: up("punch"), ms: Math.round(up("ms")), dust: up("dust"), light: up("light"), knock: up("knock") };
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

interface TableShake { x: number; y: number; rot: number; scale: number }

/**
 * When the table is struck, and how hard: once at contact, and by a bomb with each of its pulses, the boom's the hardest,
 * so what is seen, heard and felt is one blow.
 */
const ONE_STRIKE = [{ at: 0, share: 1 }];
const STRIKE_SHARE = { rigid: 0.5, heavy: 1, light: 0.4, medium: 1 };
const BOMB_STRIKES = LANDING_PULSES.bomb.map((p) => ({ at: p.offsetMs, share: STRIKE_SHARE[p.strength] }));

function strikesOf(tier: ImpactTier): readonly { at: number; share: number }[] {
  "worklet";
  return isBombTier(tier) ? BOMB_STRIKES : ONE_STRIKE;
}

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

const { breath: BREATH_FOR, groove: GROOVE_FOR, royal: ROYAL_FOR, bombLight: BOMB_LIGHT_FOR, word: WORD } = Motion.landing;

/** How much larger than the carved suit a grand play presses it into the cloth, and in how long. */
const PRESSED = { bomb: 1.35, royal: 1.6, from: 0.25, ms: 120 };

/** The carved suit's light `elapsedMs` after a landing: a swell as bright as the play is strong, or the whole suit pressed large into the cloth. */
export function landingLight(elapsedMs: number, tier: ImpactTier, height: PlayHeight = 0): { opacity: number; scale: number } {
  "worklet";
  const grand = isGrandTier(tier);
  const left = 1 - Math.min(1, elapsedMs / (grand ? BOMB_LIGHT_FOR : BREATH_FOR));
  const { light } = impactOf(tier, height);
  if (left === 0) return { opacity: 0, scale: 1 };
  if (grand) {
    const over = PRESSED.from * Math.pow(1 - Math.min(1, elapsedMs / PRESSED.ms), 2);
    return { opacity: light * Math.pow(left, 1.4), scale: (isBombTier(tier) ? PRESSED.bomb : PRESSED.royal) * (1 + over) };
  }
  return { opacity: light * Math.pow(left, 1.6), scale: 1.03 - 0.06 * left };
}

/** How wide the lit groove stands as a play lands, 1 the carved suit itself: out from under a play that would cover it. */
const GROOVE_AT: Partial<Record<ImpactTier, number>> = { triple: 1.12, straight: 1.32, roundWon: 1.12, matchWon: 1.32 };
const GROOVE = { least: 0.62, held: 0.3, press: 0.86, pressMs: 90 };

/** The light in the carved suit's groove `elapsedMs` after a landing: it leaps to the play's own strength, stands a moment and sinks back. `lit`: how much of it burns yet, from the left. */
export function grooveLight(elapsedMs: number, tier: ImpactTier, run: RunGrade = 0, height: PlayHeight = run): { opacity: number; scale: number; lit: number } {
  "worklet";
  const grand = isGrandTier(tier);
  const at = Math.min(1, elapsedMs / (grand ? BOMB_LIGHT_FOR : GROOVE_FOR));
  if (at === 1) return { opacity: 0, scale: 1, lit: 1 };
  const { light } = impactOf(tier, height);
  const left = Math.min(1, (1 - at) / (1 - GROOVE.held));
  const opacity = (GROOVE.least + (1 - GROOVE.least) * light) * Math.pow(left, 1.4);
  if (grand) return { opacity, scale: landingLight(elapsedMs, tier).scale, lit: 1 };
  const pressed = 1 - Math.pow(1 - Math.min(1, elapsedMs / GROOVE.pressMs), 2);
  return { opacity, scale: (run > 0 ? GROOVE_AT.straight! : (GROOVE_AT[tier] ?? 1)) * (GROOVE.press + (1 - GROOVE.press) * pressed), lit: run > 0 ? Math.min(1, elapsedMs / Motion.landing.lit) : 1 };
}

/** The outline that runs over the cloth, from the groove to `rim`, where it meets the table's; `strong` as it sets out. */
const WAVE = { from: 1.32, rim: 3.1, after: 90, out: 330, back: 200, strong: { run: 0.62, great: 0.8, grand: 0.95 } };

/** The suit's outline on its way over the cloth `elapsedMs` after a landing: out of a grand play and a long run to the rim, and off it back into the groove for the longest runs. */
export function waveLight(elapsedMs: number, tier: ImpactTier, run: RunGrade = 0): { opacity: number; scale: number } {
  "worklet";
  const { from, rim, after, out, back, strong } = WAVE;
  if (isGrandTier(tier)) {
    const at = Math.min(1, elapsedMs / BOMB_LIGHT_FOR);
    return { opacity: strong.grand * Math.pow(1 - at, 1.3), scale: 1 + (rim - 1) * (1 - Math.pow(1 - at, 2)) };
  }
  const gone = elapsedMs - after;
  const great = run === 3;
  if (run < 2 || gone < 0 || gone >= out + (great ? back : 0)) return { opacity: 0, scale: 1 };
  if (gone < out) {
    const at = gone / out;
    return { opacity: great ? strong.great * (1 - 0.6 * at) : strong.run * (1 - at), scale: from + (rim - from) * (1 - Math.pow(1 - at, 2)) };
  }
  const at = (gone - out) / back;
  return { opacity: strong.great * (0.4 + 0.6 * at) * Math.min(1, (1 - at) * 4), scale: rim - (rim - from) * at * at };
}

/** The played suit pressed into the cloth by a royal straight, a longer one's larger, `elapsedMs` after it lands. */
const ROYAL = { size: 1.3, more: 0.05, held: 0.45 };
export function royalPress(elapsedMs: number, cards: number): { opacity: number; scale: number } {
  "worklet";
  const at = Math.min(1, elapsedMs / ROYAL_FOR);
  if (at === 1) return { opacity: 0, scale: 1 };
  const over = PRESSED.from * Math.pow(1 - Math.min(1, elapsedMs / PRESSED.ms), 2);
  return { opacity: Math.min(1, (1 - at) / (1 - ROYAL.held)), scale: (ROYAL.size + ROYAL.more * Math.max(0, cards - 5)) * (1 + over) };
}

/** How strongly a landing raises the cloth's dust, 1 the most. */
export function dustOf(tier: ImpactTier, height: PlayHeight = 0): number {
  "worklet";
  return impactOf(tier, height).dust;
}

/** How much of a grand play's dark the cloth takes under the longest runs. */
const RUN_DARK = 0.42;

/** How dark the cloth is while a grand play or one of the longest runs falls, and as it lifts again after `contact`. */
export function bombDark(elapsedMs: number, contact: number, run: RunGrade = 0): number {
  "worklet";
  const { clears } = Motion.landing.dark;
  const peak = Motion.landing.dark.peak * (run === 3 ? RUN_DARK : 1);
  if (elapsedMs < contact) return peak * Math.pow(elapsedMs / contact, 2);
  return peak * (1 - Math.min(1, (elapsedMs - contact) / clears));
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

/** A grand play's word `elapsedMs` after its landing: stamped down onto the cloth, held, and gone. `still` leaves only the fades. */
export function playWordPose(elapsedMs: number, still: boolean): { opacity: number; scale: number } {
  "worklet";
  const t = elapsedMs - WORD.lead;
  if (t <= 0 || elapsedMs >= WORD.end) return { opacity: 0, scale: 1 };
  const stamped = stampedWord(t);
  return { opacity: Math.min(stamped.opacity, (WORD.end - elapsedMs) / WORD.out), scale: still ? 1 : stamped.scale };
}
