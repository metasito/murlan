// A match's ending on the table: the camera looks up from it into its room, the winner's frame drops in, and
// the standings and the keys are dealt beside it, on the round ending's clock.
//
// Free of runtime `@/` imports, so `node --test` can load it — docs/agents/checks.md,
// "Node's TypeScript loader".
import { MatchEnding as P } from "../tokens.ts";
import { clamp01 } from "./easing.ts";
import { easeOut, type CountSteps } from "./roundEnding.ts";

export const MATCH_STEPS: CountSteps = P;

export interface MatchOnsets {
  /** The camera starts to look up. */
  room: number;
  /** The winner's frame has landed. */
  landed: number;
  /** The keys take a press. */
  live: number;
  /** The settled board: where a tap or reduced motion jumps to. */
  settled: number;
}

export function matchEndingOnsets(rows: number): MatchOnsets {
  return {
    room: P.room,
    landed: P.frame + P.frameFor,
    live: P.actions + P.actionsFor,
    settled: Math.max(P.cheer + P.cheerFor, matchTakes(rows - 2) + P.takeFor, P.gain + (rows - 1) * P.gainStep + P.countFor, P.rate + P.rateFor),
  };
}

const settling = (k: number): number => {
  "worklet";
  return k <= 0 ? 0 : 1 + (P.over + 1) * Math.pow(k - 1, 3) + P.over * Math.pow(k - 1, 2);
};

/** The share of the way from the table (0) up into its room (1) that is gone. */
export function matchRoom(e: number): number {
  "worklet";
  return clamp01((e - P.room) / P.roomFor);
}

/** Back down to the table for the next match, or up from one that is left: the room's part of the clock, in `ms`. */
export const MATCH_BACK = { from: P.room + P.roomFor, to: P.room, ms: 480 } as const;

/** The winner's frame from above the window (0) to its place (1), a little past it on the way. */
export function matchFrame(e: number): number {
  "worklet";
  return settling(clamp01((e - P.frame) / P.frameFor));
}

export function matchTitle(e: number): number {
  "worklet";
  return easeOut(clamp01((e - P.title) / P.titleFor));
}

/** The `at`th row of the standings to be dealt, dealt to its place. */
export function matchRow(e: number, at: number): number {
  "worklet";
  return settling(clamp01((e - P.row - at * P.rowStep) / P.rowFor));
}

/** What the round before gave the `at`th row dealt, popping up as its total starts to count. */
export function matchGain(e: number, at: number): number {
  "worklet";
  return settling(clamp01((e - P.gain - at * P.gainStep) / P.rowFor));
}

/** Milliseconds since a win's words began to fall, negative before. */
export function matchStamp(e: number): number {
  "worklet";
  return e - P.stamp;
}

/** How much of what the match did to the viewer's rating has been counted. */
export function matchRated(e: number): number {
  "worklet";
  return easeOut(clamp01((e - P.rate) / P.rateFor));
}

/** When the winner takes in that they won. */
export const MATCH_TAKES = { winner: P.smile } as const;
/** When the `at`th of the others to be dealt takes in their place, on their way to it. */
export const matchTakes = (at: number): number => P.row + at * P.rowStep + P.rowFor / 2;
/** Milliseconds since the `at`th of them stood there, negative before. */
export function matchDealt(e: number, at: number): number {
  "worklet";
  return e - P.row - at * P.rowStep - P.rowFor;
}

/** The winner's hop, 0 before it and 1 once they stand again. */
export function matchCheer(e: number): number {
  "worklet";
  return clamp01((e - P.cheer) / P.cheerFor);
}

/** Milliseconds since the gold medal began to be pressed onto the winner's frame, negative before. */
export function matchMedal(e: number): number {
  "worklet";
  return e - P.medal;
}

/** The keys, which take a press only at 1. */
export function matchActions(e: number): number {
  "worklet";
  return easeOut(clamp01((e - P.actions) / P.actionsFor));
}
