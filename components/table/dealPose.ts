// The lantern mockup's `dealRun` and `flyBack` (tests/e2e/fixtures/lantern-table/index.html).
//
// JSX-free, runtime imports relative — docs/agents/checks.md, "Node's TypeScript loader".
import type { DealLeg } from "./dealSlots.ts";
import { clamp01 } from "../../lib/timeline/easing.ts";
import { evenly } from "../../lib/evenly.ts";

const DEAL_LIFT = 18;
const DEAL_FROM_DEG = -20;
const HAND_FROM_SCALE = 0.8;

export function dealEase(k: number): number {
  "worklet";
  return 1 - Math.pow(1 - k, 3);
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
  const e = dealEase(k);
  const arc = backDealArc(e, leg.to.rot, leg.to.scale);
  return { inAir: k > 0 && k < 1, dx: leg.to.dx * e, dy: leg.to.dy * e, rot: arc.rot, scale: arc.scale };
}

/** The pack the round is dealt from, in ms before the first card leaves it, how much nearer it falls from, and how high it stands, in its own heights. */
const PACK = { falls: 180, near: 0.22, seen: 70, tall: 0.13 };

/** The pack at `clockMs`: it falls on the cloth before `startMs`, or while the first cards leave a table that never waited, and goes with the last. */
export function packPose(clockMs: number, startMs: number, lastLeavesMs: number): { opacity: number; scale: number; tall: number } {
  "worklet";
  const from = Math.max(0, startMs - PACK.falls);
  if (clockMs < from || clockMs >= lastLeavesMs) return { opacity: 0, scale: 1, tall: 0 };
  const down = dealEase(clamp01((clockMs - from) / PACK.falls));
  const left = 1 - clamp01((clockMs - startMs) / (lastLeavesMs - startMs));
  return { opacity: clamp01((clockMs - from) / PACK.seen), scale: 1 + PACK.near * (1 - down), tall: PACK.tall * left };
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
