// A page's one card on its way up from what was pressed for it, and back down there: which place that was, and how the
// shut card stands at each moment between it and its own place.
//
// JSX-free, runtime imports relative — docs/agents/checks.md, "Node's TypeScript loader".
import { along } from "../lib/timeline/easing.ts";

export interface Spot {
  x: number;
  y: number;
}

let pressed: Spot | null = null;

/** Every key says where it is pressed, in window points; one pressed from a keyboard has no such place. */
export function notePress(at: { pageX?: number; pageY?: number }): void {
  pressed = at.pageX === undefined || at.pageY === undefined ? null : { x: at.pageX, y: at.pageY };
}
export const lastPress = (): Spot | null => pressed;
export function forgetPress(): void {
  pressed = null;
}

/** How wide the card is where it comes from: a glyph on home. */
const SMALL = 26;
/** How far it is turned there: nearly on its edge, and leaning. */
const TURN = { edge: 76, lean: 13 };
/** It rises first and then goes across. */
const RISES = 1.7;
/** How much of the way it takes to be there at all. */
const THERE = 0.1;
/** Its eye stands this many widths off. */
const EYE = 4;

/** `way` is 0 at the spot and 1 in its place; `card` is the shut card there, with `middle` its centre. */
export function liftPose(way: number, from: Spot, card: { middle: Spot; w: number }) {
  "worklet";
  const left = 1 - way;
  const side = from.x > card.middle.x ? 1 : -1;
  return {
    opacity: along(way, 0, THERE),
    x: (from.x - card.middle.x) * left,
    y: (from.y - card.middle.y) * left ** RISES,
    eye: card.w * EYE,
    edge: side * TURN.edge * left,
    lean: side * TURN.lean * left,
    scale: Math.pow(SMALL / card.w, left),
  };
}
