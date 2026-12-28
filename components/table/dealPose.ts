// JSX-free, runtime imports relative — docs/agents/checks.md, "Node's TypeScript loader".
import type { DealLeg } from "./dealSlots.ts";
import { clamp01 } from "../../lib/timeline/easing.ts";
import { evenly } from "../../lib/evenly.ts";
import { Motion } from "../../lib/tokens.ts";

const DEAL_LIFT = 18;
const DEAL_FROM_DEG = -20;
const HAND_FROM_SCALE = 0.8;

export function dealEase(k: number): number {
  "worklet";
  return 1 - Math.pow(1 - k, 3);
}

/** A dealt card's way over the cloth: it leaves the pack softly, runs, and glides to a stop. */
export function dealGlide(k: number): number {
  "worklet";
  return dealEase(Math.pow(k, 1.3));
}

/** How much closer the viewer's dealt cards lie to the middle of their hand until it fans open, and how open it is `sinceMs` it began. */
const GATHERED = 0.3;
export function handGathered(sinceMs: number): number {
  "worklet";
  const k = clamp01(sinceMs / Motion.deal.open);
  return GATHERED * (1 - k * k * (3 - 2 * k));
}

/** The viewer's card at eased progress `e`, turning into its resting `restRot`. */
export function handDealArc(e: number, restRot: number) {
  "worklet";
  return {
    lift: DEAL_LIFT * Math.sin(Math.PI * e),
    rot: restRot * e + DEAL_FROM_DEG * (1 - e),
    scale: HAND_FROM_SCALE + (1 - HAND_FROM_SCALE) * e,
  };
}

/** An opponent's back at eased progress `e`, turning into its fan's `restRot` and growing into the size it is held at. */
export function backDealArc(e: number, restRot: number, held: number) {
  "worklet";
  return { rot: restRot * e, scale: 1 + (held - 1) * e };
}

/** An own hand turned over in place: how long after it is taken it begins, how far apart its cards turn, and how long each takes. */
const TURN = { after: 130, apart: 22, takes: 170 };
export const handTurnMs = (cards: number): number => TURN.after + (cards - 1) * TURN.apart + TURN.takes;

/** The `order`-th card of a hand turning over at `clockMs`: how wide it is seen, and whether its back still is. */
export function handTurn(clockMs: number, order: number): { width: number; back: boolean } {
  "worklet";
  const k = clamp01((clockMs - TURN.after - order * TURN.apart) / TURN.takes);
  return { width: Math.abs(Math.cos(Math.PI * k)), back: k < 0.5 };
}

/** Where a leg's back is at `clockMs` on the deal's clock, from the pile; it is drawn only while in the air. */
export function dealFlight(leg: DealLeg, clockMs: number) {
  "worklet";
  const k = clamp01((clockMs - leg.leaveMs) / leg.flightMs);
  const e = dealGlide(k);
  const arc = backDealArc(e, leg.to.rot, leg.to.scale);
  return { inAir: k > 0 && k < 1, dx: leg.to.dx * e, dy: leg.to.dy * e, rot: arc.rot, scale: arc.scale };
}

/** The pack the round is dealt from, in ms before the first card leaves it, how much nearer it falls from, and how high it stands, in its own heights. */
const PACK = { falls: 140, near: 0.5, seen: 60, tall: 0.13 };

/** The shuffle: the pack's halves part by this share of its width, and lie together again, squared, this far into it. */
const SHUFFLE = { apart: 0.8, turn: 7, parted: 0.4, together: 0.86 };

/**
 * The pack at `clockMs`: it falls on the cloth before `startMs`, or as the shuffle begins on a table that never waited, is
 * shuffled before the first card leaves it, and goes with the last. `half` is how far each of its halves lies out, and `turn` how it is turned.
 */
export function packPose(clockMs: number, startMs: number, lastLeavesMs: number): { opacity: number; scale: number; tall: number; half: number; turn: number } {
  "worklet";
  const from = Math.max(0, startMs - PACK.falls);
  if (clockMs < from || clockMs >= lastLeavesMs) return { opacity: 0, scale: 1, tall: 0, half: 0, turn: 0 };
  const down = dealEase(clamp01((clockMs - from) / PACK.falls));
  const dealt = startMs + Motion.deal.shuffle;
  const left = 1 - clamp01((clockMs - dealt) / (lastLeavesMs - dealt));
  const s = clamp01((clockMs - startMs) / Motion.deal.shuffle);
  const part = clamp01(s / SHUFFLE.parted);
  const join = clamp01((s - SHUFFLE.parted) / (SHUFFLE.together - SHUFFLE.parted));
  const open = part * part * (3 - 2 * part) * (1 - join * join * (3 - 2 * join));
  return { opacity: clamp01((clockMs - from) / PACK.seen), scale: 1 + PACK.near * (1 - down), tall: PACK.tall * left, half: (SHUFFLE.apart / 2) * open, turn: SHUFFLE.turn * open };
}

/** A leg's pose at `clockMs` on the deal's clock, drawn only while it is in the air. */
export function dealPose(leg: DealLeg, clockMs: number) {
  "worklet";
  const f = dealFlight(leg, clockMs);
  return {
    opacity: f.inAir ? 1 : 0,
    transform: [{ translateX: f.dx }, { translateY: f.dy }, { rotate: `${f.rot}deg` }, ...evenly(f.scale)],
  };
}
