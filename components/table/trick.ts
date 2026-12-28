// JSX-free, runtime imports relative — docs/agents/checks.md, "Node's TypeScript loader".

import type { Combination } from "../../lib/game/gameEngine.ts";
import type { FlyDirection } from "../seatLayout.ts";
import type { FlightSpec } from "./useFlightClock.ts";

/** The seat a trick went to, and the how-manieth this is. */
export interface TakenBy { seat: number; nth: number }

/** Which trick of the table's this seat took last; 0 for none. */
export function wonBy(taken: TakenBy | null, seat: number): number {
  "worklet";
  return taken?.seat === seat ? taken.nth : 0;
}

/** `dir`: the side of the table it was thrown from. */
export interface TrickPlay { key: string; combo: Combination; playedBy: number; dir: FlyDirection; spec: FlightSpec }
export interface Trick { plays: readonly TrickPlay[]; swept: { plays: readonly TrickPlay[]; to: { dx: number; dy: number } } | null }

export const NO_TRICK: Trick = { plays: [], swept: null };

const ids = (plays: readonly TrickPlay[]) => new Set(plays.flatMap((p) => p.combo.cards.map((c) => c.id)));
const shares = (plays: readonly TrickPlay[], play: TrickPlay) => {
  const held = ids(plays);
  return play.combo.cards.some((c) => held.has(c.id));
};

/**
 * States can arrive out of order (a replay scrubbing back, a resync skipping the empty table), so a
 * play already lower in the trick rewinds to it, and one reusing a card on the felt (card ids repeat
 * every round) starts a fresh felt.
 */
export function playOnto(trick: Trick, play: TrickPlay): Trick {
  const at = trick.plays.findIndex((p) => p.key === play.key);
  if (at >= 0) return at === trick.plays.length - 1 ? trick : { ...trick, plays: trick.plays.slice(0, at + 1) };
  const swept = trick.swept && shares(trick.swept.plays, play) ? null : trick.swept;
  if (shares(trick.plays, play)) return { plays: [play], swept };
  return { plays: [...trick.plays, play], swept };
}

/** The felt a jump leaves: the whole trick as the tape has it, the plays already there among it as they lie. */
export function layTrick(trick: Trick, plays: readonly TrickPlay[]): Trick {
  const swept = trick.swept && plays.some((p) => shares(trick.swept!.plays, p)) ? null : trick.swept;
  return { plays: plays.map((p) => trick.plays.find((held) => held.key === p.key) ?? p), swept };
}

export function sweepTrick(trick: Trick, to: { dx: number; dy: number }): Trick {
  return { plays: [], swept: { plays: trick.plays, to } };
}

export function clearTrick(trick: Trick): Trick {
  return trick.plays.length === 0 ? trick : { ...trick, plays: [] };
}

export function sweepEnded(trick: Trick): Trick {
  return trick.swept === null ? trick : { ...trick, swept: null };
}

export type PlayRole = "top" | "beaten" | "buried";

export function roleOf(plays: readonly TrickPlay[], i: number): PlayRole {
  const fromTop = plays.length - 1 - i;
  return fromTop === 0 ? "top" : fromTop === 1 ? "beaten" : "buried";
}

/** How a taken trick leaves, in ms: a beat to see who won it, closing to one stack, and the way to its winner. */
const TAKING = { beat: 250, close: 160, fly: 320 };
export const TRICK_BEAT_MS = TAKING.beat;
export const CLOSES_MS = TAKING.close;
export const FLIES_MS = TAKING.fly;
export const SWEEP_MS = TAKING.close + TAKING.fly;
/** From the pass that closes a trick until its cards are its winner's, which is when the turn is theirs to see. */
export const TRICK_TAKEN_MS = TRICK_BEAT_MS + SWEEP_MS;
/** The stack's size as it reaches its winner, its turn on the way, and from how much of the way on it fades. */
const TAKEN = { scale: 0.45, turn: 12, solid: 0.72 };

/** The taken trick `elapsedMs` after its beat: how far each play has closed to the stack, and where the stack stands on its way. */
export function sweepPose(elapsedMs: number, to: { dx: number; dy: number }): { closed: number; x: number; y: number; rot: number; scale: number; opacity: number } {
  "worklet";
  const c = Math.min(1, Math.max(0, elapsedMs / TAKING.close));
  const f = Math.min(1, Math.max(0, (elapsedMs - TAKING.close) / TAKING.fly));
  const gone = f * f;
  return {
    closed: 1 - (1 - c) * (1 - c),
    x: gone * to.dx,
    y: gone * to.dy,
    rot: (to.dx < 0 ? -1 : 1) * TAKEN.turn * gone,
    scale: 1 - (1 - TAKEN.scale) * gone,
    opacity: gone < TAKEN.solid ? 1 : 1 - (gone - TAKEN.solid) / (1 - TAKEN.solid),
  };
}

export const topPlay = (plays: readonly TrickPlay[]) => plays.at(-1) ?? null;
