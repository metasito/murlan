// The server imports this: relative `.ts` imports only (tests/tooling/libGameBoundary.test.ts) —
// docs/agents/checks.md, "Node's TypeScript loader".
import { Motion } from "../tokens.ts";

const D = Motion.deal;

/** How long every dealt card flies, from the pile to its seat. */
export const DEAL_FLIGHT_MS = D.glide;

/** The mean gap between two rounds of `rounds`: a longer hand is dealt faster, never for longer. */
const beatMs = (rounds: number): number => Math.min(Motion.stagger.deal, D.most / Math.max(1, rounds - 1));

/**
 * When the `round`-th of `rounds` leaves the pile, from the deal's start: the viewer's at `slot` null, an opponent's
 * behind it by its slot, top, left, right. The dealer's hand comes into its rhythm and out of it: `D.slow`.
 */
export function dealLeaveMs(round: number, slot: number | null, rounds: number): number {
  const beat = beatMs(rounds);
  const last = Math.max(1, rounds - 1);
  const along = round + (D.slow * last * Math.sin((2 * Math.PI * round) / last)) / (2 * Math.PI);
  return D.shuffle + Math.round(beat * (along + (slot === null ? 0 : D.seat * (slot + 1))));
}

/** When each of a seat's `count` cards lands at it, dealt in `rounds`, `offsetMs` after the deal starts. */
export function dealArrivalsMs(count: number, offsetMs: number, slot: number | null, rounds: number): number[] {
  return Array.from({ length: count }, (_, round) => offsetMs + dealLeaveMs(round, slot, rounds) + DEAL_FLIGHT_MS);
}

/** When the viewer's dealt hand fans open, `offsetMs` after the deal starts; it is open where the deal ends. */
export const dealOpensMs = (rounds: number, offsetMs: number): number => offsetMs + dealLeaveMs(rounds - 1, LAST_SLOT, rounds) + DEAL_FLIGHT_MS;
const LAST_SLOT = 2;

/** Where the server's deal gate starts the deal, after the state that deals it (`turnGates.ts`). */
export const DEAL_GATE_OFFSET_MS = Motion.duration.reveal;

/** When the deal is done and play may begin, past every landing; the server's exchange floor computes it too. */
export function dealEndMs(counts: readonly number[], offsetMs: number): number {
  if (counts.length === 0) return 0;
  return dealOpensMs(Math.max(...counts), offsetMs) + D.open;
}
