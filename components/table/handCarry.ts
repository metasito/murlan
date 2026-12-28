// What a drag on the hand decides, and where it draws the cards it carries.
//
// A carried card's place is in the row's own points, from the middle of the row's foot: the one
// point of the row that holds still when the hand changes size under a finger.
//
// JSX-free, runtime imports relative — docs/agents/checks.md, "Node's TypeScript loader".
import { HELD_SCALE, type CardPlace, type HandStrips } from "../handLayout.ts";
import { clamp01 } from "../../lib/timeline/easing.ts";
import { LONG_PRESS_MS } from "../../lib/tokens.ts";

/**
 * How far the finger travels before the hold becomes a drag. The gate the tap
 * needs: below it the press belongs to the card it is on, so selecting one to
 * play cannot be spent on a rearrangement nobody asked for. It is
 * react-native-gesture-handler's own default pan distance, a hand's width above
 * the wobble a thumb has while it decides.
 */
export const DRAG_SLOP = 10;
/** An unheld drag is upward past this much climb while it climbs more than it crosses: the pile is a diagonal away from either end of the hand. */
const UP_SLOP = 14;

/** `arrange` moves cards along the hand, `throw` takes them to the table, `along` is the row's own slide or pan. */
export type Travel = "arrange" | "throw" | "along";

/** What a finger's travel since it landed means. `along` is whether this touch has already slid or panned, which it then keeps to. */
export function travelOf(dx: number, dy: number, touch: { held: boolean; along: boolean; throws: boolean }): Travel | null {
  "worklet";
  const [x, y] = [Math.abs(dx), Math.abs(dy)];
  if (touch.held) return x < DRAG_SLOP && y < DRAG_SLOP ? null : "arrange";
  if (touch.throws && !touch.along && dy <= -UP_SLOP && y > x) return "throw";
  return x > y ? "along" : null;
}

/** The cards a drag that starts on `grabbed` carries, in hand order: every picked one if it is picked, else it alone. */
export function carriedIds(hand: readonly string[], grabbed: string, picked: readonly string[]): string[] {
  "worklet";
  return picked.includes(grabbed) ? hand.filter((id) => picked.includes(id)) : [grabbed];
}

export type Release = "play" | "reorder" | "return";

/** What letting go does. Off turn nothing is played: a card being arranged is put in its slot wherever it is let go. */
export function releaseOf(travel: Exclude<Travel, "along">, at: { canceled: boolean; pastLine: boolean; onTurn: boolean }): Release {
  "worklet";
  if (at.canceled) return "return";
  if (travel === "throw") return at.pastLine ? "play" : "return";
  return at.pastLine && at.onTurn ? "play" : "reorder";
}

/** How far up the cloth between the resting hand and the pile's foot the finger goes before a drop is a play. */
const LINE_SHARE = 0.6;
/** The same line, in card heights over the hand, for a hand with no pile over it. */
const LINE_CARDS = 0.75;

/** The line a drop is a play above, from the row's foot (up is negative). `ceiling` is `TableLayout.handCeiling`. */
export function playLine(row: { visibleH: number; cardH: number; ceiling: number }): number {
  const cloth = row.ceiling - row.visibleH;
  return -row.visibleH - (Number.isFinite(cloth) ? Math.max(0, cloth) * LINE_SHARE : row.cardH * LINE_CARDS);
}

/** A card's centre and turn, off the point it is measured from. */
export interface Offset {
  dx: number;
  dy: number;
  rot: number;
}
export const NO_OFFSET: Offset = { dx: 0, dy: 0, rot: 0 };

const FAN_STEP = 0.3;
const FAN_WIDTH = 1.5;
const FAN_TURN = 5;
const FAN_SPREAD = 24;

/** `count` cards held as one small closed fan, each from the card at `grabbed`. */
export function closedFan(count: number, grabbed: number, cardW: number): Offset[] {
  "worklet";
  const gaps = Math.max(1, count - 1);
  const step = cardW * Math.min(FAN_STEP, FAN_WIDTH / gaps);
  const turn = Math.min(FAN_TURN, FAN_SPREAD / gaps);
  const mid = (count - 1) / 2;
  const sag = (i: number) => {
    "worklet";
    return ((i - mid) * (i - mid) * step * Math.sin((turn * Math.PI) / 180)) / 2;
  };
  return Array.from({ length: count }, (_, i) => ({ dx: (i - grabbed) * step, dy: sag(i) - sag(grabbed), rot: (i - mid) * turn }));
}

const LEAN_MAX = 8;
/** The sideways speed, in points a second, that leans a card all the way. */
const LEAN_SPEED = 900;

/** How far a carried card leans into its own sideways speed, in degrees. */
export function leanOf(velocityX: number): number {
  "worklet";
  return Math.max(-1, Math.min(1, velocityX / LEAN_SPEED)) * LEAN_MAX;
}

const HOME_TURN = 6;

/** The turn a card sent home sets off with, into its way there, and loses as it arrives. */
export function homeTurn(dx: number): number {
  "worklet";
  return dx < 0 ? -HOME_TURN : HOME_TURN;
}

/** Which way a pressed card tips, -1 to 1: towards the side of its strip the finger is on. */
export function pressSide(strips: Pick<HandStrips, "lefts" | "widths">, i: number, x: number): number {
  "worklet";
  const half = strips.widths[i] / 2;
  return Math.max(-1, Math.min(1, (x - strips.lefts[i] - half) / half));
}

/** Where and when a press came down, and how far along the row its card then stood. */
export interface Press {
  id: string;
  x: number;
  y: number;
  at: number;
  left: number;
}

/**
 * Whether a finger at (`x`, `y`) is the last press come again: a first touch ends the hand's
 * growing at once, which can carry the next card under a second one that never moved.
 */
export function pressedAgain(was: Press | null, x: number, y: number, at: number, leftNow: number | undefined): was is Press {
  "worklet";
  if (was === null || leftNow === undefined || leftNow === was.left) return false;
  return at - was.at <= LONG_PRESS_MS && Math.hypot(x - was.x, y - was.y) <= DRAG_SLOP;
}

/** The slot of the hand without `ids` that a drag starting at `grabbed` opens at. */
export function firstGap(hand: readonly string[], grabbed: number, ids: readonly string[]): number {
  "worklet";
  let at = 0;
  for (let i = 0; i < grabbed; i++) if (!ids.includes(hand[i])) at++;
  return at;
}

/** A card's centre where the row places it, from the middle of the row's foot. */
export function homeOf(place: Pick<CardPlace, "restX" | "bottom" | "rot">, cardH: number): Offset {
  "worklet";
  return { dx: place.restX, dy: -place.bottom - cardH / 2, rot: place.rot };
}

export interface CardPose {
  tx: number;
  ty: number;
  rot: number;
  scale: number;
}

/** What a drag does to one card: `by` runs from 0 in the hand to 1 at the finger. */
export interface Carried {
  by: number;
  /** The finger, and the card's place off it. */
  hold: { x: number; y: number } & Offset;
  lean: number;
  /** Where the card is being put down, from its own place. */
  land: Offset;
}

/** `rest`, the pose the row gives the card about `home`, moved by what a drag does to it. */
export function carriedPose(rest: CardPose, home: Pick<Offset, "dx" | "dy">, c: Carried): CardPose {
  "worklet";
  const tx = rest.tx + c.land.dx;
  const ty = rest.ty + c.land.dy;
  const rot = rest.rot + c.land.rot;
  if (c.by === 0) return { tx, ty, rot, scale: rest.scale };
  const rad = (c.lean * Math.PI) / 180;
  const x = c.hold.x + c.hold.dx * Math.cos(rad) - c.hold.dy * Math.sin(rad) - home.dx;
  const y = c.hold.y + c.hold.dx * Math.sin(rad) + c.hold.dy * Math.cos(rad) - home.dy;
  return {
    tx: tx + (x - tx) * c.by,
    ty: ty + (y - ty) * c.by,
    rot: rot + (c.hold.rot + c.lean - rot) * c.by,
    scale: rest.scale + (HELD_SCALE - rest.scale) * c.by,
  };
}

/** How dark the shadow under a carried card is the moment it leaves the hand, of what it is a card's height up. */
const SHADOW_LEAST = 0.3;

/** The shadow under a card carried `ty` off its place, 0 to 1: longer the higher it is. */
export function carriedShadow(by: number, ty: number, cardH: number): number {
  "worklet";
  const up = clamp01(-ty / cardH);
  return clamp01(by) * (SHADOW_LEAST + (1 - SHADOW_LEAST) * up);
}
