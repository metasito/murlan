// The server imports this: relative `.ts` imports only (tests/tooling/libGameBoundary.test.ts) —
// docs/agents/checks.md, "Node's TypeScript loader".
import { Motion } from "../tokens.ts";

/** How long every dealt card flies, from the pile to its seat. */
export const DEAL_FLIGHT_MS = Motion.duration.travel;

/**
 * When the `round`-th card leaves the pile, from the deal's start: the viewer's at `slot` null,
 * an opponent's a beat behind by its slot, top, left, right (the lantern mockup's `dealRun`).
 */
export function dealLeaveMs(round: number, slot: number | null): number {
  const lag = slot === null ? 0 : Motion.deal.seat * (slot + 1);
  return Motion.deal.lead + round * Motion.stagger.deal + lag;
}

/** When each of a seat's `count` cards lands at it, `offsetMs` after the deal starts. */
export function dealArrivalsMs(count: number, offsetMs: number, slot: number | null): number[] {
  return Array.from({ length: count }, (_, round) => offsetMs + dealLeaveMs(round, slot) + DEAL_FLIGHT_MS);
}

/** Where the server's deal gate starts the deal, after the state that deals it (`turnGates.ts`). */
export const DEAL_GATE_OFFSET_MS = Motion.duration.reveal;

/** What a deal's wait for an idle table leaves of the gate's slack: the network's share, which the client cannot see. */
export const DEAL_HOLD_MARGIN_MS = DEAL_GATE_OFFSET_MS / 2;

/** How long after it mounts a deal starting `offsetMs` in may wait for the table to go idle, ending `DEAL_HOLD_MARGIN_MS` short of the server's deal gate at the latest. */
export function dealHoldMs(offsetMs: number): number {
  return Math.max(0, DEAL_GATE_OFFSET_MS - DEAL_HOLD_MARGIN_MS - offsetMs);
}

/** When the deal is done and play may begin, past every landing; the server's exchange floor computes it too. */
export function dealEndMs(counts: readonly number[], offsetMs: number): number {
  if (counts.length === 0) return 0;
  return offsetMs + Motion.deal.lead + Math.max(...counts) * Motion.stagger.deal + Motion.deal.tail;
}
