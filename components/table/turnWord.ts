// JSX-free, runtime imports relative — docs/agents/checks.md, "Node's TypeScript loader".

import { Motion } from "../../lib/tokens.ts";

const { notice: COMES, shift: GOES } = Motion.duration;
/** Two words read at a glance: any notice's reading time would leave them on the table into the play. */
const HOLD_MS = 900;
export const TURN_WORD_MS = COMES + HOLD_MS + GOES;

/** The share of the viewer's clock that passes untouched before the word comes back. */
const REMIND_AT = 0.5;

/** "Your turn", `ms` after it began: how much of it shows, and how much of its own rise is still to go. `still` fades it in place. */
export function turnWordPose(ms: number, still: boolean): { opacity: number; below: number } {
  "worklet";
  if (ms <= 0 || ms >= TURN_WORD_MS) return { opacity: 0, below: 0 };
  const coming = Math.min(1, ms / COMES);
  const going = Math.max(0, (ms - COMES - HOLD_MS) / GOES);
  return { opacity: coming * (1 - going), below: still ? 0 : (1 - coming) * (1 - coming) };
}

/** How long until an untouched turn is called again, or null where its half has gone by. */
export function reminderMs(clock: { seconds: number; ranMs: number }): number | null {
  const ms = clock.seconds * 1000 * REMIND_AT - clock.ranMs;
  return ms > 0 ? ms : null;
}
