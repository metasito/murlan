// What the lamps over the table draw: how dark each lamp's shade lies on the cloth, how bright it burns on the rim and on
// its figure, and where the glint runs that carries the light from one seat to the next.
//
// JSX-free, runtime imports relative — docs/agents/checks.md, "Node's TypeScript loader".

import type { FlyDirection } from "../seatLayout.ts";
import { RIM_ART } from "./clothRect.ts";

/** How strongly the lamp over each seat burns, 0 to 1, `bottom` being the viewer's hand; `swell` lifts the whole table towards full light and `dip` takes every lamp down, 0 to 1; `own` is what is added to one seat's lamp alone, -1 to 1: past its full strength it lightens the shade round it. */
export interface LampLevels extends Readonly<Record<FlyDirection, number>> {
  swell: number;
  dip: number;
  own: Readonly<Record<FlyDirection, number>>;
}

export const LAMP_SIDES = ["bottom", "right", "top", "left"] as const satisfies readonly FlyDirection[];

/** How dark the even shade is that the table lies in where no lamp burns: its pictures are painted in full light, and every lamp is the shade round it. */
export const REST_SHADE = 0.58;
/** How much darker all of a table is that one low lamp stands over and nobody plays at. */
export const LOW_LAMP = 0.12;

/** How strongly a lamp at `level` burns with what is done to it, which may be past 1. */
export function burning(level: number, dip: number, own: number): number {
  "worklet";
  return Math.max(0, level * (1 - dip) + own);
}

/** How brightly a lamp that burns so shines on what stands under it: a swell lights what stands under the others too. */
export function shines(burns: number, swell: number): number {
  "worklet";
  return Math.min(1, burns + swell);
}

const at = (side: FlyDirection, l: LampLevels) => {
  "worklet";
  return burning(l[side], l.dip, l.own[side]);
};

const allLit = (l: LampLevels) => {
  "worklet";
  return Math.min(1, at("bottom", l)) + Math.min(1, at("right", l)) + Math.min(1, at("top", l)) + Math.min(1, at("left", l));
};

/** The opacity of the shade a seat's lamp leaves round its light: several lamps at once share it out, so that two light more than one. */
export function shadeOf(side: FlyDirection, l: LampLevels): number {
  "worklet";
  const burns = at(side, l);
  return (Math.min(1, burns) / Math.max(1, allLit(l))) * Math.max(0, 1 - l.swell - Math.max(0, burns - 1));
}

/** The opacity of the even shade the table lies in where no lamp burns. */
export function restOf(l: LampLevels): number {
  "worklet";
  return REST_SHADE * Math.max(0, 1 - allLit(l)) * (1 - l.swell);
}

/** How brightly a seat's lamp shines on the rim. */
export function burnOf(side: FlyDirection, l: LampLevels): number {
  "worklet";
  return shines(at(side, l), l.swell);
}

const { rimW: WIDE, corner, rim } = RIM_ART;
const IN = rim / 2;
const R = corner - IN;
const ARC = (Math.PI / 2) * R;
const ACROSS = WIDE - 2 * corner;
/** How far under the rim's top edge the run begins and ends beside the viewer's hand, and a side seat's light stands, in the picture's units. */
const FOOT = 330;
const SIDE = 100;
const UP = FOOT - corner;
const WHOLE = 2 * (UP + ARC) + ACROSS;
/** How long the whole run along the rim is, from its left foot to its right one. */
export const RIM_RUN = WHOLE;
/** Where the run turns into its first corner, and where it is round it; the other is the same from its end. */
export const RIM_TURNS = { from: UP, to: UP + ARC };
const AT = { left: FOOT - SIDE, top: WHOLE / 2, right: WHOLE - FOOT + SIDE };

/** The way along the rim from one seat to the next, from its left foot up and round to its right one: in the order of play, and down the near side to the hand of a player beside it. */
export function glintRun(from: FlyDirection, to: FlyDirection): { from: number; to: number } {
  "worklet";
  if (from === "bottom") return { from: to === "left" ? 0 : WHOLE, to: to === "bottom" ? WHOLE : AT[to] };
  return { from: AT[from], to: to === "bottom" ? (from === "right" ? WHOLE : 0) : AT[to] };
}

/** The point `s` along the rim, from its top left corner in the picture's units, and the way it runs there in degrees. */
export function rimAt(s: number): { x: number; y: number; turn: number } {
  "worklet";
  const half = WHOLE / 2;
  const mirrored = s > half;
  const at = mirrored ? WHOLE - s : s;
  let x = IN;
  let y = FOOT - at;
  let turn = -90;
  if (at > UP + ARC) {
    x = corner + at - UP - ARC;
    y = IN;
    turn = 0;
  } else if (at > UP) {
    const a = (at - UP) / R;
    x = corner - R * Math.cos(a);
    y = corner - R * Math.sin(a);
    turn = -90 + (a * 180) / Math.PI;
  }
  return mirrored ? { x: WIDE - x, y, turn: -turn } : { x, y, turn };
}

/** Where on the rim the light that is held for a seat stands: by it, or to both sides of the viewer's hand. */
export function heldAt(side: FlyDirection): { x: number; y: number }[] {
  return (side === "bottom" ? [HELD_LOW, WHOLE - HELD_LOW] : [AT[side]]).map((s) => {
    const { x, y } = rimAt(s);
    return { x, y };
  });
}
const HELD_LOW = 48;

/** The glint `t` of its way, 0 to 1: it lifts off one light and sinks into the next. */
export function glintLight(t: number): number {
  "worklet";
  return t <= 0 || t >= 1 ? 0 : Math.min(1, 3 * Math.sin(Math.PI * t));
}
