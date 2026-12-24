// What a seat's held hand does when something happens to it: which beat an event plays, and the pose
// that beat goes to before it comes back to `REST`.
//
// JSX-free, runtime imports relative — docs/agents/checks.md, "Node's TypeScript loader".

import type { Motion } from "../../lib/tokens.ts";
import type { HandPose } from "../fanGeometry.ts";

type Step = keyof typeof Motion.duration;

/** The pose a beat reaches, the step it takes to get there and the step it takes back to `REST`. */
export interface HandBeat extends HandPose { out: Step; back: Step }

/** What the seat holds and does, as its hand sees it. */
export interface HandState { held: number; dealing: boolean; onTurn: boolean; passed: boolean }

/** The cards a play takes to recoil the hand all the way. */
const BIG_PLAY = 5;

/** The beat the change from `was` to `now` plays: the event that took the cards wins over the turn it ends. */
export function beatFor(was: HandState, now: HandState): HandBeat | null {
  if (now.dealing) return null;
  if (was.dealing) return { lift: 0.3, open: 0.5, out: "shift", back: "reveal" };
  const played = was.held - now.held;
  if (played > 0) {
    const force = Math.min(1, played / BIG_PLAY);
    return { lift: -0.25 - 0.25 * force, open: 0.97 - 0.07 * force, out: "tap", back: "shake" };
  }
  if (now.passed && !was.passed) return { lift: -0.3, open: 0.92, out: "tap", back: "travel" };
  if (now.onTurn && !was.onTurn) return { lift: 1, open: 0.84, out: "shift", back: "shake" };
  return null;
}
