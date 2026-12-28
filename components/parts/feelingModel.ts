// How a player takes the place they came in: the face they make, the one gesture that comes with it and how they then hold themselves.
//
// JSX-free, runtime imports relative — docs/agents/checks.md, "Node's TypeScript loader".
import { clamp01, eased } from "../../lib/timeline/easing.ts";

/** `champion`: who won the match, over a round's winner only in how they hold themselves. */
export type Feeling = "champion" | "proud" | "content" | "shrug" | "downcast";

/** `rot` turns the head about its neck, in degrees; `head` lowers it into the collar and `body` the whole of them, in card widths. */
export interface Bearing { rot: number; head: number; body: number }

/** A head turned less deep into the collar than `COVERS` of its turn shows where the picture is cut. */
export const COVERS = 0.0028;
const HELD: Readonly<Record<Feeling, Bearing & { moves: number }>> = {
  champion: { rot: -7, head: 0.02, body: -0.03, moves: 760 },
  proud: { rot: -5, head: 0.014, body: -0.02, moves: 600 },
  content: { rot: 4, head: 0.012, body: 0, moves: 480 },
  shrug: { rot: 9, head: 0.03, body: -0.05, moves: 600 },
  downcast: { rot: -8, head: 0.04, body: 0.03, moves: 600 },
};
/** What each does on the way there: a champion's head rocks while the whole of them leaps, the proud lift, the content nod, the shrug goes higher than it stays, the downcast draw a breath first. */
const GESTURE = { rocks: 6, lifts: 0.07, nods: 0.035, shrugs: 0.05, breath: 0.018 };
/** The share of its time a gesture takes to turn the head. */
const TURNS = 0.55;

/** How long after it begins a feeling's gesture stands still. */
export const feelingFor = (feeling: Feeling): number => HELD[feeling].moves;

/** How somebody holds themselves `ms` after a feeling took them: upright before, still after. */
export function bearingAt(feeling: Feeling, ms: number): Bearing {
  "worklet";
  const { rot, head, body, moves } = HELD[feeling];
  const k = clamp01(ms / moves);
  if (k === 0) return { rot: 0, head: 0, body: 0 };
  if (k === 1) return { rot, head, body };
  const arc = Math.sin(Math.PI * k);
  if (feeling === "downcast") {
    const sinks = eased(clamp01((k - 0.2) / 0.8), "inOutSoft");
    return { rot: rot * sinks, head: head * sinks, body: body * sinks - GESTURE.breath * Math.sin(Math.PI * clamp01(k / 0.5)) };
  }
  const turned = eased(clamp01(k / TURNS), "back");
  if (feeling === "champion") {
    const rocks = GESTURE.rocks * Math.sin(3 * Math.PI * k) * (1 - k);
    return { rot: rot * turned + rocks, head: head * turned + COVERS * Math.abs(rocks), body: body * turned };
  }
  if (feeling === "proud") return { rot: rot * turned, head: head * turned, body: body * turned - GESTURE.lifts * Math.sin(Math.PI * clamp01(k / 0.7)) };
  if (feeling === "content") return { rot: rot * turned, head: head * turned + GESTURE.nods * arc, body };
  return { rot: rot * turned, head: head * turned, body: body * turned - GESTURE.shrugs * arc };
}

/** What the one who came `order`th of `of` feels, 0 for the winner; those who stand together came in together. */
export function feelingOf(order: number, of: number): Exclude<Feeling, "champion"> {
  if (order === 0) return "proud";
  if (order === of - 1) return "downcast";
  return order === 1 ? "content" : "shrug";
}

/** The same by `place` among all of them, 1 for the first: who shares the last of `places` is as downcast as one alone in it. */
export function feelingAt(place: number, places: readonly number[]): Exclude<Feeling, "champion"> {
  return feelingOf(place > 1 && place === Math.max(...places) ? places.length - 1 : place - 1, places.length);
}
