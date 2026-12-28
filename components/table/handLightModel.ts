// The lamp's light on the viewer's fan as that comes nearer: its place, its curve and its strength.
//
// JSX-free, runtime imports relative — docs/agents/checks.md, "Node's TypeScript loader".
import type { HandRow } from "../handLayout.ts";
import { clamp01 } from "../../lib/timeline/easing.ts";

/** How strong the whole of it is: the one number to turn. */
const STRENGTH = 1;
/** What the fan's foot still lacks of the light, how much less of that its head lacks, and what the light adds as it passes. */
const SHADE = 0.27;
const HEAD_LESS = 0.6;
const BAND = 0.15;
const DARK = [34, 14, 10];
const WARM = [255, 246, 228];
/** In heights of the fan: the band's half width, how far under the foot it waits, how far past the head it ends, and how far over it the shade is whole. */
const WIDE = 0.15;
const UNDER = 0.24;
const PAST = 0.1;
const EDGE = 0.34;
/** A single card's edge is straight: a circle this large is too, over its width. */
const FLAT = 4000;
/** The share of the way after which it goes out. */
const GOES = 0.92;
/** What it is until the lamp comes, before the shade has gathered: about the veil of a hand not on the move. */
export const VEILED = 0.4;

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

/** The light's one picture: its size, where in it the band's middle lies, and its colours outward from the circle's own centre. */
export function lightPicture({ w, h, radius }: LitFan): { width: number; height: number; band: number; centre: number; reach: number; stops: { at: number; rgb: number[]; a: number }[] } {
  const band = (1 + UNDER + 0.1) * h;
  const below = 3 * WIDE * h;
  const reach = radius + band;
  const stops = Array.from({ length: 33 }, (_, i) => {
    const off = -below + ((band + below) * i) / 32;
    const over = off / h;
    // Weaker the further ahead of the band, so that the picture may go out as it rises and the head still not darken first.
    const shade = STRENGTH * SHADE * soft((over + 0.06) / EDGE) * ((1 - HEAD_LESS) / (1 - HEAD_LESS + HEAD_LESS * Math.max(0, over)));
    const light = STRENGTH * BAND * Math.exp(-((over / WIDE) ** 2)) * soft(i / 4);
    const a = light + shade * (1 - light);
    return { at: (radius + off) / reach, rgb: DARK.map((dark, c) => (a === 0 ? WARM[c] : Math.round((WARM[c] * light + dark * shade * (1 - light)) / a))), a };
  });
  return { width: w, height: band + below + (w * w) / (8 * radius), band, centre: band + radius, reach, stops };
}

/** How far under the fan's head the band's middle is, and how strong the picture is, once the hand is `share` of its way nearer. */
export function lightAt(share: number, h: number): { y: number; opacity: number } {
  "worklet";
  const goes = Math.max(0, (share - GOES) / (1 - GOES));
  return { y: h * (1 + UNDER - share * (1 + UNDER + PAST)), opacity: (1 - HEAD_LESS * share) * (1 - goes * goes * (3 - 2 * goes)) };
}
