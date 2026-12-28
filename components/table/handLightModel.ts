// The lamp's light on the viewer's fan as that comes nearer: its place, its curve and its strength.
//
// JSX-free, runtime imports relative — docs/agents/checks.md, "Node's TypeScript loader".
import type { HandRow } from "../handLayout.ts";
import type { FlyDirection } from "../seatLayout.ts";
import { clamp01 } from "../../lib/timeline/easing.ts";

/** How strong the whole of it is: the one number to turn. */
const STRENGTH = 1;
/** What the fan lacks of the light where the lamp's pool is not, what of that stays between its middle and its rim, and what the light adds along the rim as that passes. */
const SHADE = 0.13;
const FALLS = 0.07;
const RIM = 0.09;
const DARK = [34, 14, 10];
const WARM = [255, 246, 228];
/** The pool's radius, in ways from the fan's middle to its ends: it holds the whole of it at rest. */
const POOL = 1.45;
/** Where it rests: under the fan's head, in heights of the fan. */
const RESTS = 0.28;
/** How near its middle waits, in radii from the fan: the corner next to that lamp has some of its light already. */
const WAITS = 0.95;
/** A single card's edge is straight: a circle this large is too, over its width. */
const FLAT = 4000;
/** How strong it is as the turn begins, before the shade has gathered: the veil of a hand not on the move. */
export const VEILED = 0.4;

/** The seat whose lamp hands the light over to the viewer's. */
export type LightFrom = "right" | "left" | "top";
/** From the fan's middle towards it. */
const TOWARDS = { right: { x: 0.9, y: -0.44 }, left: { x: -0.9, y: -0.44 }, top: { x: 0, y: -1 } } as const;

/** Where the light comes from: the seat it is leaving, or stands at still; null where nobody can say, as when the viewer's own lamp burnt all along. */
export function lightFrom(pass: { from: FlyDirection; to: FlyDirection } | null, burns: Readonly<Record<FlyDirection, number>>): LightFrom | null {
  "worklet";
  if (burns.bottom >= 1) return null;
  if (pass?.to === "bottom") return pass.from === "bottom" ? null : pass.from;
  return burns.right > 0 ? "right" : burns.left > 0 ? "left" : burns.top > 0 ? "top" : null;
}

/** A hand's fan as the light meets it: the middle of its upper edge in the row's box and off the hand zone's centre, its width, what is seen of its height, the radius its upper edge curves by, and how far its sides lean outward, in degrees. */
export interface LitFan { x: number; top: number; zoneTop: number; w: number; h: number; cardH: number; radius: number; lean: number; /** How far under the head its two upper corners are. */ corner: number }

export function litFan(row: Pick<HandRow, "cards" | "size" | "base" | "visibleH" | "arcRise" | "left">, raise: number): LitFan | null {
  const { cards, size, base, visibleH, arcRise, left } = row;
  if (cards.length === 0) return null;
  const heads = cards.map(({ restX, restY, rot }) => {
    const turn = (rot * Math.PI) / 180;
    return { x: restX + (Math.sin(turn) * size.h) / 2, y: restY - (Math.cos(turn) * size.h) / 2 };
  });
  const [first, last] = [heads[0], heads[heads.length - 1]];
  const zoneTop = (heads[(heads.length - 1) >> 1].y + heads[heads.length >> 1].y) / 2;
  const half = (last.x - first.x) / 2;
  const sag = (first.y + last.y) / 2 - zoneTop;
  const top = zoneTop - base + visibleH;
  const h = visibleH - top + arcRise / 2 + raise;
  const lean = cards[cards.length - 1].rot;
  const turn = (lean * Math.PI) / 180;
  return {
    x: (first.x + last.x) / 2 - left,
    top,
    zoneTop,
    w: 2 * half + size.w * Math.cos(turn),
    h,
    cardH: size.h,
    radius: sag > 0 ? Math.min(FLAT, (half * half + sag * sag) / (2 * sag)) : FLAT,
    lean,
    corner: sag + (size.w * Math.sin(turn)) / 2,
  };
}

/** A box by its upper left corner, about which it is turned, in the box it lies in. */
export interface Turned { left: number; top: number; width: number; height: number; turn: number }
interface Free { x: number; y: number; width: number; height: number; turn: number }

function turned(x: number, y: number, degrees: number): { x: number; y: number } {
  const [sin, cos] = [Math.sin((degrees * Math.PI) / 180), Math.cos((degrees * Math.PI) / 180)];
  return { x: x * cos - y * sin, y: x * sin + y * cos };
}

/** The fan's outline as three boxes, each in the one before: one's left side lies along the fan's, the next's right side, and the last's two round upper corners meet in its curve. */
export function fanClip(fan: LitFan): { left: Turned; right: Turned; curve: Turned } {
  const { w, h, lean, corner } = fan;
  const [width, height] = [2 * w, h + 2 * w];
  const over = turned(-width, 0, lean);
  const curve = curveOf(fan);
  const free = {
    left: { x: -w / 2, y: corner, width, height, turn: -lean },
    right: { x: w / 2 + over.x, y: corner + over.y, width, height, turn: lean },
    curve: { x: -curve.width / 2, y: 0, ...curve, turn: 0 },
  };
  const within = (box: Free, parent: Free): Turned => {
    const at = turned(box.x - parent.x, box.y - parent.y, -parent.turn);
    return { left: at.x, top: at.y, width: box.width, height: box.height, turn: box.turn - parent.turn };
  };
  return { left: within(free.left, { x: 0, y: 0, width: 0, height: 0, turn: 0 }), right: within(free.right, free.left), curve: within(free.curve, free.right) };
}

export function curveOf({ w, h, radius }: LitFan): { width: number; height: number } {
  // The corners' curve is a little steeper towards the fan's ends than the circle.
  const even = 0.933;
  const half = Math.max(w, Math.sqrt((radius * h) / even / 2) + 1);
  return { width: 2 * half, height: (2 * even * half * half) / radius };
}

const soft = (x: number) => {
  const c = clamp01(x);
  return c * c * (3 - 2 * c);
};

/** The light's one picture, the pool a lamp throws: its box about its middle, just what the fan can come to see of it, and its colours outward from there, the last of them on to the box's ends. */
export function lightPicture(fan: Pick<LitFan, "w" | "h">): { width: number; height: number; x: number; y: number; reach: number; stops: { at: number; rgb: number[]; a: number }[] } {
  const radius = poolOf(fan.w, fan.h);
  const past = 1.2;
  const stops = Array.from({ length: 41 }, (_, i) => {
    const out = (past * i) / 40;
    const shade = STRENGTH * (FALLS * soft((out - 0.25) / 0.45) + SHADE * soft((out - 0.78) / 0.34));
    const light = STRENGTH * RIM * Math.exp(-(((out - 0.78) / 0.12) ** 2));
    const a = light + shade * (1 - light);
    return { at: i / 40, rgb: DARK.map((dark, c) => (a === 0 ? WARM[c] : Math.round((WARM[c] * light + dark * shade * (1 - light)) / a))), a };
  });
  const x = Math.ceil(fan.w / 2 + lightAt(0, fan.w, fan.h, "right").x);
  const y = Math.ceil(RESTS * fan.h);
  return { width: 2 * x, height: Math.ceil(y + fan.h - lightAt(0, fan.w, fan.h, "top").y), x, y, reach: past * radius, stops };
}

function poolOf(w: number, h: number): number {
  "worklet";
  return POOL * Math.hypot(w / 2, 0.6 * h);
}

/** Where the pool's middle is off the middle of the fan's head, once the hand is `share` of its way nearer. With nowhere to come from it is at rest all along. */
export function lightAt(share: number, w: number, h: number, from: LightFrom | null): { x: number; y: number } {
  "worklet";
  const { x, y } = TOWARDS[from ?? "top"];
  const reach = (Math.abs(x) * w) / 2 + Math.abs(y) * RESTS * h;
  const left = from === null ? 0 : (reach + WAITS * poolOf(w, h)) * (1 - share);
  return { x: x * left, y: RESTS * h + y * left };
}
