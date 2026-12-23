// What a seat's held hand does when something happens to it: which beat an event plays, and the pose
// that beat goes to and comes back from. Every beat ends at `REST`, the pose the felt's shadows and
// the throws are measured from.
//
// JSX-free, runtime imports relative — docs/agents/checks.md, "Node's TypeScript loader".

import type { Motion } from "../../lib/tokens.ts";
import type { OpponentSide } from "../seatLayout.ts";

type Step = keyof typeof Motion.duration;

/** `lift`: 1 raised toward the pile, below 0 drawn back to the player. `open`: the share of its spread the hand stands open. */
export interface HandPose { lift: number; open: number }
export const REST: HandPose = { lift: 0, open: 1 };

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
    return { lift: -0.25 - 0.25 * force, open: 0.86 - 0.26 * force, out: "tap", back: "shake" };
  }
  if (now.passed && !was.passed) return { lift: -0.3, open: 0.92, out: "tap", back: "travel" };
  if (now.onTurn && !was.onTurn) return { lift: 1, open: 1, out: "shift", back: "shake" };
  return null;
}

/** How far a raised hand moves toward the pile at scale 1, and how much longer its cards draw, nearer the eye. */
const LIFT = 8;
const NEARER = 0.05;

/**
 * The pose as transforms about the hand's grip: it slides along the line to the pile and opens across it. Never wider than at
 * rest: a side hand has under a point to spare between its name and the seat's foot on the narrowest phones.
 */
export function poseTransform(side: OpponentSide, { lift, open }: HandPose, scale: number) {
  "worklet";
  const slide = (side === "right" ? -1 : 1) * LIFT * scale * lift;
  const near = 1 + NEARER * Math.max(0, lift);
  return side === "top"
    ? [{ translateX: 0 }, { translateY: slide }, { scaleX: open }, { scaleY: near }]
    : [{ translateX: slide }, { translateY: 0 }, { scaleX: near }, { scaleY: open }];
}
