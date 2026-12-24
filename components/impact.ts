// The impact a landing earns: its tier, the table's dip, the light out of the carved suit, a bomb's word and
// the landed group's wobble.
//
// JSX-free, runtime imports relative — docs/agents/checks.md, "Node's TypeScript loader".

import type { Combination } from "@/lib/game/gameEngine";
import { Motion } from "../lib/tokens.ts";

/** A card leaving a fan starts at a fan card's size (`FAN`, fanGeometry.ts), as a share of its size on the cloth. */
export const FAN_CARD_SCALE = 0.435;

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

export type ImpactTier = "ordinary" | "straight" | "bomb" | "roundWon" | "matchWon";

/** The tier a played combination's own shape lands at, on its own. */
export function comboImpactTier(comboType: Combination["type"]): ImpactTier {
  if (comboType === "bomb") return "bomb";
  if (comboType === "straight" || comboType === "royal_straight") return "straight";
  return "ordinary";
}

/**
 * The tier one landing falls at, once whatever it closed is folded in. One landing fires one tier,
 * and a bomb outranks the round or the match it closes: it is the surprise, their end is expected (#101).
 */
export function landingTier(input: {
  comboType: Combination["type"];
  roundOver: boolean;
  matchOver: boolean;
  /** The viewer won what this landing closes: the match when `matchOver`, else the round. A pending outcome is not a win. */
  viewerWon: boolean;
}): ImpactTier {
  const playTier = comboImpactTier(input.comboType);
  if (playTier === "bomb" || !input.roundOver || !input.viewerWon) return playTier;
  return input.matchOver ? "matchWon" : "roundWon";
}

const { dip: DIP_FOR, breath: BREATH_FOR, bombLight: BOMB_LIGHT_FOR, word: WORD } = Motion.landing;
const DIP = 1.2;
const BOMB_DIP = 4;

/** How far the table drops under a landing at scale 1; nothing when the player asked for less motion or no shake. */
export function dipDepth(tier: ImpactTier, reduceMotion: boolean, shakeOff: boolean): number {
  "worklet";
  return reduceMotion || shakeOff ? 0 : tier === "bomb" ? BOMB_DIP : DIP;
}

/** The table's drop `elapsedMs` after a landing of `depth`: down at once, and back through a decaying swing. */
export function tableDip(elapsedMs: number, depth: number): number {
  "worklet";
  if (elapsedMs >= DIP_FOR) return 0;
  const t = elapsedMs / 1000;
  return depth * Math.exp(-10 * t) * Math.cos(34 * t);
}

/** The carved suit's light `elapsedMs` after a landing: a faint breath, or a bomb's that grows as it fades. */
export function landingLight(elapsedMs: number, bomb: boolean): { opacity: number; scale: number } {
  "worklet";
  const left = 1 - Math.min(1, elapsedMs / (bomb ? BOMB_LIGHT_FOR : BREATH_FOR));
  if (left === 0) return { opacity: 0, scale: 1 };
  if (bomb) return { opacity: 0.9 * Math.pow(left, 1.5), scale: 0.8 + 3.2 * (1 - Math.pow(left, 2.2)) };
  return { opacity: 0.34 * Math.pow(left, 1.6), scale: 1.03 - 0.06 * left };
}

/** The bomb's word `elapsedMs` after its landing: stamped down onto the cloth, held, and gone. `still` leaves only the fades. */
export function bombWordPose(elapsedMs: number, still: boolean): { opacity: number; scale: number } {
  "worklet";
  const t = elapsedMs - WORD.lead;
  if (t <= 0 || elapsedMs >= WORD.end) return { opacity: 0, scale: 1 };
  const opacity = Math.min(1, t / WORD.in, (WORD.end - elapsedMs) / WORD.out);
  if (still) return { opacity, scale: 1 };
  if (t < WORD.stamp) return { opacity, scale: 1.5 - 0.5 * (t / WORD.stamp) };
  const rung = (t - WORD.stamp) / 1000;
  return { opacity, scale: 1 - 0.05 * Math.exp(-11 * rung) * Math.cos(28 * rung) };
}

/** What the lamp's own flare does at a tier's landing, if anything. */
type FlareKind = "none" | "brief" | "settle";

export function flareKindFor(tier: ImpactTier): FlareKind {
  "worklet";
  if (tier === "bomb") return "brief";
  if (tier === "matchWon") return "settle";
  return "none";
}
