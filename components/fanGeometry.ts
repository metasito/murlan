// A seat's hand of backs, the viewer's own held fan seen from across the table: feet at the seat that holds it, heads fanned
// toward the pile about a point behind the hand, each card tilted, curled round and lit from above.
//
// JSX-free, runtime imports relative — docs/agents/checks.md, "Node's TypeScript loader".

import { CARD_BACK_H, CARD_BACK_W } from "./cardFaceModel.ts";
import { keyScale, type OpponentSide } from "./seatLayout.ts";

/**
 * Lengths in points of the table's furniture, turns in degrees. `lean` stands the heads up toward the eye, `radius` is from the
 * point the cards turn about to their middles, `spread` a full hand's whole turn, `step` the most between two neighbours and
 * `wrap` the curl at the ends. `out` is the middle card's middle from the seat's own: that is the hand's grip.
 */
export const FAN = { cardH: 47, lean: 26, radius: 60, spread: { top: 66, side: 58 }, step: 8.5, wrap: 24, perspective: 300, out: { top: 79, side: 102 } } as const;
/** The last card, held alone: drawn nearer, that much `back` toward its player, tipped, and higher over the cloth. */
const ALONE = { scale: 1.12, back: 4, turn: 8, drop: 1.7 } as const;
/** The count a full hand's bounds are read to. */
const FULL = 13;

/** Which way a back's mark stands in each seat's hand: up at the top, toward the pile at the sides. */
export const FAN_TURN: Record<OpponentSide, number> = { top: 0, left: 90, right: -90 };
/** Which way the cards' heads point: at the pile. */
const HEADS: Record<OpponentSide, number> = { top: 180, left: 90, right: -90 };
const TOWARD_PILE: Record<OpponentSide, { x: number; y: number }> = { top: { x: 0, y: 1 }, left: { x: 1, y: 0 }, right: { x: -1, y: 0 } };

/** The light over the table, from above the screen's top edge and in front of it. */
const LIGHT = [0, -0.5, 0.866] as const;

// ─── 4×4 matrices, column-major as CSS `matrix3d` and React Native's `matrix` ──

type M4 = number[];
const rad = (d: number) => (d * Math.PI) / 180;
const IDENTITY: M4 = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];

function mul(a: M4, b: M4): M4 {
  const out = new Array<number>(16);
  for (let c = 0; c < 4; c++)
    for (let r = 0; r < 4; r++) out[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
  return out;
}
const chain = (...ms: M4[]): M4 => ms.reduce(mul, IDENTITY);
const translate = (x: number, y: number, z = 0): M4 => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1];
const perspective = (d: number): M4 => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, -1 / d, 0, 0, 0, 1];
function rotateX(deg: number): M4 {
  const [c, s] = [Math.cos(rad(deg)), Math.sin(rad(deg))];
  return [1, 0, 0, 0, 0, c, s, 0, 0, -s, c, 0, 0, 0, 0, 1];
}
function rotateY(deg: number): M4 {
  const [c, s] = [Math.cos(rad(deg)), Math.sin(rad(deg))];
  return [c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, 0, 0, 0, 1];
}
function rotateZ(deg: number): M4 {
  const [c, s] = [Math.cos(rad(deg)), Math.sin(rad(deg))];
  return [c, s, 0, 0, -s, c, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
}
function project(m: M4, x: number, y: number): [number, number] {
  const w = m[3] * x + m[7] * y + m[15];
  return [(m[0] * x + m[4] * y + m[12]) / w, (m[1] * x + m[5] * y + m[13]) / w];
}

/**
 * `matrix` with every point of the back at one depth, drawn exactly where it was: the page never uses a flat view's output
 * depth but to sort. Safari and iOS split overlapping views where their depths cross, so tilted backs cut through each other;
 * on one plane they are painted in order. Not for Android, which draws in order and reads that row back as the view's tilt.
 */
export function flattened(matrix: readonly number[]): M4 {
  const flat = [...matrix];
  [flat[2], flat[6], flat[10], flat[14]] = [0, 0, 1, 0];
  return flat;
}

// ─── The hand ─────────────────────────────────────────────────────────────────

function cardStep(n: number, spread: number): number {
  return n < 2 ? 0 : Math.min(FAN.step, spread / (n - 1));
}

/** The light on one back, laid over its art: a sheen this strong, standing at this share of its width, and how much of the light is lost. */
export interface BackLight {
  sheen: number;
  at: number;
  dark: number;
}

/** One back as drawn, in paint order: `matrix` turns its `w` × `h` box about its middle, which stands on the hand's grip. */
export interface HeldBack {
  w: number;
  h: number;
  matrix: number[];
  /** Its four corners as the page draws them, from the hand's grip, clockwise from its own top left. */
  corners: [number, number][];
  light: BackLight;
  /** One point down the screen in the back's own frame: the way its shadow falls. */
  down: { x: number; y: number };
}

export interface HeldFan {
  scale: number;
  /** From the seat's own middle to the hand's grip. */
  grip: { x: number; y: number };
  backs: HeldBack[];
  /** The hand's shadow on the cloth, from the grip. */
  shadow: { x: number; y: number; w: number; h: number };
}

/**
 * A seat's hand of `count` backs at the table's `scale`. Each back carries its whole chain, the camera, the hand's lean and its
 * own place in the hand, because React Native has no `preserve-3d`: a back is a flat view with one 3D transform, and backs are
 * painted in the hand's own order. The front back is the one nearest the light: the uppermost of a side hand.
 */
export function heldFan(side: OpponentSide, count: number, scale: number): HeldFan {
  const u = keyScale(scale);
  const n = Math.max(0, count);
  const alone = n === 1;
  const way = TOWARD_PILE[side];
  const reach = (side === "top" ? FAN.out.top : FAN.out.side) * u;
  const h = FAN.cardH * u * (alone ? ALONE.scale : 1);
  const w = h * (CARD_BACK_W(1) / CARD_BACK_H(1));
  const radius = FAN.radius * u;
  const depth = FAN.perspective * u;
  const lean = rotateX(-FAN.lean);
  const hold = chain(rotateZ(HEADS[side]), translate(0, alone ? ALONE.back * u : 0), perspective(depth), lean);
  const spin = FAN_TURN[side] - HEADS[side];
  const step = cardStep(n, side === "top" ? FAN.spread.top : FAN.spread.side);
  const half = ((n - 1) / 2) * step;
  const facing = chain(rotateZ(HEADS[side]), lean);
  const box: [number, number][] = [[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]];
  const first = side === "right" ? -1 : 1;
  const backs = Array.from({ length: n }, (_, i): HeldBack => {
    const t = alone ? -ALONE.turn * first : first * (half - i * step);
    const curl = alone ? 0 : (FAN.wrap * t) / Math.max(half, step * 6);
    const turn = chain(rotateZ(t), rotateY(curl));
    const matrix = chain(hold, translate(0, radius), rotateZ(t), translate(0, -radius), rotateY(curl), rotateZ(spin));
    const fall = rad(-(HEADS[side] + t + spin));
    return {
      w,
      h,
      matrix,
      corners: box.map(([x, y]) => project(matrix, x, y)),
      light: lit(chain(facing, turn), facing, n < 2 ? 0 : 1 - i / (n - 1)),
      down: { x: -Math.sin(fall) * u * (alone ? ALONE.drop : 1), y: Math.cos(fall) * u * (alone ? ALONE.drop : 1) },
    };
  });
  return { scale, grip: { x: way.x * reach, y: way.y * reach }, backs, shadow: shadowOf(backs, u * (alone ? ALONE.drop : 1)) };
}

/** How far past its cards a hand's shadow fades out, and how far down the screen it falls: it is held over the cloth. */
const CLOTH = { past: 9, drop: 6 } as const;

function shadowOf(backs: readonly HeldBack[], u: number): HeldFan["shadow"] {
  const xs = backs.flatMap((back) => back.corners.map(([x]) => x));
  const ys = backs.flatMap((back) => back.corners.map(([, y]) => y));
  if (xs.length === 0) return { x: 0, y: 0, w: 0, h: 0 };
  const [x, y] = [Math.min(...xs) - CLOTH.past * u, Math.min(...ys) + (CLOTH.drop - CLOTH.past) * u];
  return { x, y, w: Math.max(...xs) + CLOTH.past * u - x, h: Math.max(...ys) + (CLOTH.drop + CLOTH.past) * u - y };
}

/** The light on a back turned as `turned` in a hand facing `facing`, `depth` (0 the front, 1 the last) into it. */
function lit(turned: M4, facing: M4, depth: number): BackLight {
  const toward = (m: M4) => m[8] * LIGHT[0] + m[9] * LIGHT[1] + m[10] * LIGHT[2];
  return {
    sheen: 0.46 * Math.exp(-(((depth - 0.12) / 0.42) ** 2)),
    at: 0.38 + 0.4 * depth,
    dark: Math.max(0, 0.24 * depth ** 1.4 - 0.5 * (toward(turned) - toward(facing))),
  };
}

/** Where each back of `now` stood in the fuller hand `was`: cards leave from its middle, so its front back and its last one are still its ends. */
export function stoodIn(was: HeldFan, now: HeldFan): Pick<HeldBack, "matrix" | "corners">[] {
  const left = was.backs.length - now.backs.length;
  return now.backs.map(({ w }, i) => {
    const from = was.backs[i < now.backs.length / 2 ? i : i + left];
    const size = from.w / w;
    return { matrix: from.matrix.map((v, k) => (k < 8 ? v * size : v)), corners: from.corners };
  });
}

/** `share` of the way from `a` to `b`, number by number: near enough for a back closing up by a few degrees, whose matrix and corners both take it. */
export function between(a: readonly number[], b: readonly number[], share: number): number[] {
  "worklet";
  return b.map((v, i) => a[i] + (v - a[i]) * share);
}

/** `lift`: 1 the hand held up toward the eye, below 0 drawn back. `open`: the share of its spread the hand stands open. */
export interface HandPose { lift: number; open: number }
export const REST: HandPose = { lift: 0, open: 1 };

/** How much larger a hand held all the way up draws. */
const NEARER = 0.06;

/** What a pose does to a hand: scaled along each axis about its grip, which never moves. */
export interface HandStretch { sx: number; sy: number }

/**
 * A hand comes nearer the eye about its own middle, and opens across the line to the pile.
 */
export function handStretch(side: OpponentSide, { lift, open }: HandPose): HandStretch {
  "worklet";
  const near = 1 + NEARER * lift;
  return side === "top" ? { sx: near * open, sy: near } : { sx: near, sy: near * open };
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
/** Air under the top hand held up, for the tilted corner of a play below it. */
const PLAY_CORNER = 3;
/** From `FULL` cards on a hand only draws more points of one curve, which this many backs sample to within a hundredth of a point. */
const CURVE = 133;

/**
 * The most any count's hand takes, from its seat's own middle: how far the top hand reaches toward the pile, held all the way
 * up, and how wide it is, a side hand's height about its seat and how far it reaches inboard.
 */
export function drawnFanBounds(scale: number): FanBounds {
  const cached = known.get(scale);
  if (cached) return cached;
  const counts = [...Array.from({ length: FULL }, (_, i) => i + 1), CURVE];
  const at = (side: OpponentSide, pose?: HandPose) => counts.flatMap((n) => fanCorners({ dx: 0, dy: 0 }, side, n, scale, pose).flat());
  const top = at("top");
  const left = at("left");
  const out = {
    topReach: Math.max(...at("top", { ...REST, lift: 1 }).map(([, y]) => y)) + PLAY_CORNER * keyScale(scale),
    topW: Math.max(...top.map(([x]) => x)) - Math.min(...top.map(([x]) => x)),
    sideH: 2 * Math.max(...left.map(([, y]) => Math.abs(y))),
    sideReach: Math.max(...left.map(([x]) => x)),
  };
  known.set(scale, out);
  return out;
}
