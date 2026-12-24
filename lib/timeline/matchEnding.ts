// A match's ending on the table: the camera looks up from it into its room, the winner's frame drops in, and
// the standings and the keys are dealt beside it, on the round ending's clock.
//
// Free of runtime `@/` imports, so `node --test` can load it — docs/agents/checks.md,
// "Node's TypeScript loader".
import { MatchEnding as P } from "../tokens.ts";
import { eased } from "../../components/parts/camera.ts";
import { clamp01, easeOut, type CountSteps } from "./roundEnding.ts";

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
    settled: Math.max(P.cheer + P.cheerFor, P.gain + (rows - 1) * P.gainStep + P.countFor),
  };
}

const settling = (k: number): number => {
  "worklet";
  return k <= 0 ? 0 : 1 + (P.over + 1) * Math.pow(k - 1, 3) + P.over * Math.pow(k - 1, 2);
};

/** How far the camera has looked up from the table (0) into the room (1). */
export function matchRoom(e: number): number {
  "worklet";
  return eased(clamp01((e - P.room) / P.roomFor), "inOutSoft");
}

/** The winner's frame from above the window (0) to its place (1), a little past it on the way. */
export function matchFrame(e: number): number {
  "worklet";
  return settling(clamp01((e - P.frame) / P.frameFor));
}

export function matchTitle(e: number): number {
  "worklet";
  return easeOut(clamp01((e - P.title) / P.titleFor));
}

/** Row `at` of the standings, dealt to its place. */
export function matchRow(e: number, at: number): number {
  "worklet";
  return settling(clamp01((e - P.row - at * P.rowStep) / P.rowFor));
}

/** Milliseconds since a win's words began to fall, negative before. */
export function matchStamp(e: number): number {
  "worklet";
  return e - P.stamp;
}

/** The winner's hop, 0 before it and 1 once they stand again. */
export function matchCheer(e: number): number {
  "worklet";
  return clamp01((e - P.cheer) / P.cheerFor);
}

/** The keys, which take a press only at 1. */
export function matchActions(e: number): number {
  "worklet";
  return easeOut(clamp01((e - P.actions) / P.actionsFor));
}
