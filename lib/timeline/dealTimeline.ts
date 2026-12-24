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

/** Every fourth of the viewer's `count` cards is felt as it lands, from the first card's start. */
const FELT_EVERY = 4;
export const dealFelt = (count: number): number[] => dealArrivalsMs(count, 0, null).filter((_, i) => (i + 1) % FELT_EVERY === 0);

/** Where the server's deal gate starts the deal, after the state that deals it (`turnGates.ts`). */
export const DEAL_GATE_OFFSET_MS = Motion.duration.reveal;

/** When the deal is done and play may begin, past every landing; the server's exchange floor computes it too. */
export function dealEndMs(counts: readonly number[], offsetMs: number): number {
  if (counts.length === 0) return 0;
  return offsetMs + Motion.deal.lead + Math.max(...counts) * Motion.stagger.deal + Motion.deal.tail;
}
