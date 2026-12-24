// A seat's hand of backs: a flat fan on the cloth in front of its medal, heads toward the pile.
//
// JSX-free, runtime imports relative — docs/agents/checks.md, "Node's TypeScript loader".

import { keyScale, type OpponentSide } from "./seatLayout.ts";

/** In points of the table's furniture: a back's size, how far its middle stands from the pinch, and the pinch from the seat's own middle. */
export const FAN = { cardW: 28, cardH: 39, radius: 54.5, pinch: { top: 21.5, side: 39.5 } } as const;
/** The angle between two backs, and between a hand's first and last however many it holds. */
const STEP = 9;
const SPREAD = 66;
/** The count from which a hand only draws more backs of one span. */
const FULL = 13;

/** The turn a card leaves a hand at, and lands in it with. */
export const FAN_TURN: Record<OpponentSide, number> = { top: 0, left: -90, right: 90 };
const HEADS: Record<OpponentSide, number> = { top: 180, left: 90, right: -90 };

const rad = (d: number) => (d * Math.PI) / 180;

/** One back as drawn, in paint order: its `w` × `h` box turned by `rot` about `origin`, which stands on the hand's grip. */
export interface HeldBack {
  w: number;
  h: number;
  origin: { x: number; y: number };
  rot: number;
  /** Its four corners as the page draws them, from the hand's grip, clockwise from the top left. */
  corners: [number, number][];
}

export interface HeldFan {
  /** From the seat's own middle to the hand's grip. */
  grip: { x: number; y: number };
  backs: HeldBack[];
}

export function heldFan(side: OpponentSide, count: number, scale: number): HeldFan {
  const u = keyScale(scale);
  const [w, h, radius] = [FAN.cardW * u, FAN.cardH * u, FAN.radius * u];
  const heads = rad(HEADS[side]);
  const pinch = (side === "top" ? FAN.pinch.top : FAN.pinch.side) * u;
  const n = Math.max(0, count);
  const step = n < 2 ? 0 : Math.min(STEP, SPREAD / (n - 1));
  const far = radius + h / 2;
  const near = radius - h / 2;
  const box: [number, number][] = [[-w / 2, -far], [w / 2, -far], [w / 2, -near], [-w / 2, -near]];
  const backs = Array.from({ length: n }, (_, i): HeldBack => {
    const rot = HEADS[side] + (i - (n - 1) / 2) * step;
    const [c, s] = [Math.cos(rad(rot)), Math.sin(rad(rot))];
    return { w, h, origin: { x: w / 2, y: far }, rot, corners: box.map(([x, y]) => [x * c - y * s, x * s + y * c]) };
  });
  return { grip: { x: Math.sin(heads) * pinch, y: -Math.cos(heads) * pinch }, backs };
}

/** `lift`: 1 the cards stood up toward the eye, below 0 laid back. `open`: the share of its spread the hand stands open. */
export interface HandPose { lift: number; open: number }
export const REST: HandPose = { lift: 0, open: 1 };

/** How much longer a hand stood all the way up draws. */
const TALLER = 0.06;

/** What a pose does to a hand: scaled along each axis about its grip, which never moves. */
export interface HandStretch { sx: number; sy: number }

/**
 * A hand stands up along the line to the pile and opens across it, from the pinch that holds it. Never wider than at rest:
 * a side hand's name stands just under its last back.
 */
export function handStretch(side: OpponentSide, { lift, open }: HandPose): HandStretch {
  "worklet";
  const tall = 1 + TALLER * lift;
  return side === "top" ? { sx: open, sy: tall } : { sx: tall, sy: open };
}

/** A point of a hand, from its grip, where `stretch` draws it. */
export function stretched([x, y]: readonly [number, number], stretch: HandStretch): [number, number] {
  "worklet";
  return [x * stretch.sx, y * stretch.sy];
}

/** Each back's four corners as the page draws them, from the pile, for a seat whose ring stands at `ring` from it. */
export function fanCorners(ring: { dx: number; dy: number }, side: OpponentSide, count: number, scale: number, pose: HandPose = REST): [number, number][][] {
  const fan = heldFan(side, count, scale);
  const [x, y] = [ring.dx + fan.grip.x, ring.dy + fan.grip.y];
  const stretch = handStretch(side, pose);
  return fan.backs.map((back) => back.corners.map((corner): [number, number] => {
    const [cx, cy] = stretched(corner, stretch);
    return [x + cx, y + cy];
  }));
}

/** The middle of what a seat's hand draws, from the pile: where a card it plays or gives leaves from. */
export function fanPoint(ring: { dx: number; dy: number }, dir: OpponentSide, scale: number, count: number, pose?: HandPose): { x: number; y: number; rot: number } {
  const all = fanCorners(ring, dir, Math.max(1, count), scale, pose).flat();
  const xs = all.map(([x]) => x);
  const ys = all.map(([, y]) => y);
  return { x: (Math.min(...xs) + Math.max(...xs)) / 2, y: (Math.min(...ys) + Math.max(...ys)) / 2, rot: FAN_TURN[dir] };
}

export interface FanBounds {
  topReach: number;
  topW: number;
  sideH: number;
  sideReach: number;
}
const known = new Map<number, FanBounds>();

/**
 * The most any count's hand takes, from its seat's own middle: how far the top hand reaches toward the pile and how wide
 * it is, a side hand's height about its seat and how far it reaches inboard.
 */
export function drawnFanBounds(scale: number): FanBounds {
  const cached = known.get(scale);
  if (cached) return cached;
  const counts = Array.from({ length: FULL }, (_, i) => i + 1);
  const at = (side: OpponentSide) => counts.flatMap((n) => fanCorners({ dx: 0, dy: 0 }, side, n, scale).flat());
  const top = at("top");
  const left = at("left");
  const out = {
    topReach: Math.max(...top.map(([, y]) => y)),
    topW: Math.max(...top.map(([x]) => x)) - Math.min(...top.map(([x]) => x)),
    sideH: 2 * Math.max(...left.map(([, y]) => Math.abs(y))),
    sideReach: Math.max(...left.map(([x]) => x)),
  };
  known.set(scale, out);
  return out;
}
