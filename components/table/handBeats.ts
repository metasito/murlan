// What a seat's held hand does when something happens to it: which beat an event plays, and how far
// that beat lifts it before it comes back to rest.
//
// JSX-free, runtime imports relative — docs/agents/checks.md, "Node's TypeScript loader".

import type { Motion } from "../../lib/tokens.ts";

type Step = keyof typeof Motion.duration;

/** The lift a beat reaches, the step it takes to get there and the step it takes back to rest. */
export interface HandBeat { lift: number; out: Step; back: Step }

/** What the seat holds and does, as its hand sees it. */
export interface HandState { held: number; dealing: boolean; onTurn: boolean; passed: boolean }

/** The cards a play takes to recoil the hand all the way. */
const BIG_PLAY = 5;

/** The beat the change from `was` to `now` plays: the event that took the cards wins over the turn it ends. */
export function beatFor(was: HandState, now: HandState): HandBeat | null {
  if (now.dealing) return null;
  if (was.dealing) return { lift: 0.6, out: "shift", back: "reveal" };
  const played = was.held - now.held;
  if (played > 0) {
    const force = Math.min(1, played / BIG_PLAY);
    return { lift: -0.5 - 0.5 * force, out: "tap", back: "shake" };
  }
  if (now.onTurn && !was.onTurn) return { lift: 1, out: "shift", back: "shake" };
  return null;
}
