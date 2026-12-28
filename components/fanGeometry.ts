// A seat's hand of backs, held upright before its player's face: feet together at the grip, heads fanned round it, each card a
// flat sheet a hair in front of the last. The player reads the faces; the table sees the backs.
//
// JSX-free, runtime imports relative — docs/agents/checks.md, "Node's TypeScript loader".

import { CARD_BACK_H, CARD_BACK_W } from "./cardFaceModel.ts";
import { keyScale, seatDisc, type OpponentSide } from "./seatLayout.ts";

/**
 * `card` and `grip` are shares of the seat's medal: a card's height, and how far under the medal's middle the cards turn. `foot`
 * is how much of a card lies under that point, a share of its height. `yaw` turns a hand to the pile and `pitch` leans it back,
 * in degrees. `perspective` and `thick`, from one card to the next, are points of the furniture.
 */
export const FAN = {
  side: { card: 42 / 66, grip: 61 / 66, yaw: 22 },
  top: { card: 40 / 66, grip: 57 / 66, yaw: 0 },
  foot: 0.08,
  pitch: 10,
  perspective: 420,
  thick: 0.4,
} as const;
/** The last card, held alone: nearer, so larger, `up` as many points of the furniture as leave the eyes free, and squarer to the table; its turns in degrees. */
const ALONE = { scale: 1.2, up: { side: 4, top: 1.6 }, yaw: 0.6, tilt: { side: 4, top: 3 } } as const;
/** The count that opens a hand all the way; past it the cards only stand closer. */
const FULL = 13;

/** The light on the cards, above them and a little to the left, in degrees from upright. */
const LIGHT_FROM = -15;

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
 * depth but to sort. iOS splits overlapping views where their depths cross, so tilted backs cut through each other;
 * on one plane they are painted in order. Not for Android, which draws in order and reads that row back as the view's tilt.
 */
export function flattened(matrix: readonly number[]): M4 {
  const flat = [...matrix];
  [flat[2], flat[6], flat[10], flat[14]] = [0, 0, 1, 0];
  return flat;
}

/** Where a back's box lies before its matrix, `x` its left side from the hand's grip. */
export interface BackBox { x: number; w: number; h: number }

/** A page's box for a back: whole points, and as wide as it is drawn across its middle to within half of one. A browser moves a box's sides to whole pixels before its matrix, and further on a coarser screen. */
export function pageBox({ h, corners: [a, b, c, d] }: Pick<HeldBack, "h" | "corners">): BackBox {
  const w = Math.round(Math.hypot(b[0] - a[0] + c[0] - d[0], b[1] - a[1] + c[1] - d[1]) / 2);
  return { x: -Math.floor(w / 2), w, h: 2 * Math.round(h / 2) };
}

/**
 * The flat transform nearest a back's own, as CSS `matrix(…)` takes it. A browser keeps each view in perspective as a picture of its
 * own and splits the table under and over it into full-screen ones; a card this small leaves its corners by a third of a point. An
 * upright back keeps its box's width and whole points: a side that stands straight between two of them is moved to a pixel too.
 */
export function onPage({ x, w, h }: BackBox, [a, b, c, d]: HeldBack["corners"]): number[] {
  const along = (k: 0 | 1) => (b[k] - a[k] + c[k] - d[k]) / (2 * w);
  const down = (k: 0 | 1) => (d[k] - a[k] + c[k] - b[k]) / (2 * h);
  const middle = (k: 0 | 1) => (a[k] + b[k] + c[k] + d[k]) / 4;
  const moved = middle(0) - x - w / 2;
  const upright = Math.abs(along(1)) < 1e-6;
  return [upright ? 1 : along(0), along(1), down(0), down(1), upright ? Math.round(moved) : moved, middle(1)];
}

// ─── The hand ─────────────────────────────────────────────────────────────────

/** A card's height in a seat's hand, before the hand's own turn; the last card, held alone, stands larger. */
export function heldCardH(side: OpponentSide, scale: number): number {
  return (side === "top" ? FAN.top : FAN.side).card * seatDisc(scale);
}

/** How far a hand of `count` stands open, in degrees from its first card to its last: fewer cards, a flatter arch. */
export function fanSpread(count: number): number {
  const gaps = Math.min(count, FULL) - 1;
  return gaps < 1 ? 0 : (15.3 - 0.47 * gaps) * gaps;
}

/** The light on one back, laid over its art: what its head gains in white and its foot loses in black, and how much is lost all over. */
export interface BackLight {
  head: number;
  foot: number;
  dark: number;
}

/** One back as drawn, in paint order: `matrix` turns its `w` × `h` box about its middle, which stands on the hand's grip. */
export interface HeldBack {
  w: number;
  h: number;
  matrix: number[];
  /** Its four corners as the page draws them, from the hand's grip, clockwise from its own top left. */
  corners: [number, number][];
  /** Its turn about the grip, in degrees, clockwise. */
  turn: number;
  light: BackLight;
  /** What it casts, in its own frame: its line of contact, then its shadow. */
  casts: Cast[];
}

export interface Cast { x: number; y: number; blur: number; alpha: number }

export interface HeldFan {
  scale: number;
  /** From the seat's own middle to the point the cards turn about. */
  grip: { x: number; y: number };
  backs: HeldBack[];
  /** The hand's shadow on the cloth, from the grip; none for a hand held off the table's side. */
  shadow: { x: number; y: number; w: number; h: number } | null;
}

/**
 * A seat's hand of `count` backs at the table's `scale`. Each back carries its whole chain, the camera, the hand's own turn and
 * its place in the hand, because React Native has no `preserve-3d`: a back is a flat view with one 3D transform, and backs are
 * painted in the hand's own order, the front one at the end nearer the pile.
 */
export function heldFan(side: OpponentSide, count: number, scale: number): HeldFan {
  const u = keyScale(scale);
  const n = Math.max(0, count);
  const alone = n === 1;
  const hold = side === "top" ? FAN.top : FAN.side;
  const mirror = side === "right" ? -1 : 1;
  const disc = seatDisc(scale);
  const inHand = heldCardH(side, scale);
  const h = inHand * (alone ? ALONE.scale : 1);
  const w = h * (CARD_BACK_W(1) / CARD_BACK_H(1));
  const spread = fanSpread(n);
  const held = chain(translate(0, (1 - FAN.foot) * (h - inHand) - (alone ? ALONE.up[side === "top" ? "top" : "side"] * u : 0)), perspective(FAN.perspective * u), rotateX(-FAN.pitch), rotateY(mirror * hold.yaw * (alone ? ALONE.yaw : 1)));
  // On the back behind it, at its outer side; the last card's falls on what is behind the hand.
  const fall = alone ? { x: 0, y: 4 * u, blur: 8 * u, alpha: 0.28 } : { x: -1.1 * mirror * u, y: 0.7 * u, blur: 2.8 * u, alpha: 0.5 };
  const casts = [{ x: 0, y: 0, blur: 1 * u, alpha: 0.8 }, fall];
  const box: [number, number][] = [[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]];
  const backs = Array.from({ length: n }, (_, i): HeldBack => {
    const turn = mirror * (alone ? ALONE.tilt[side === "top" ? "top" : "side"] : (i / (n - 1) - 0.5) * spread);
    const matrix = chain(held, rotateZ(turn), translate(0, (FAN.foot - 0.5) * h, i * FAN.thick * u));
    return { w, h, matrix, corners: box.map(([x, y]) => project(matrix, x, y)), turn, light: lit(turn, alone ? 0 : 1 - i / (n - 1), alone), casts };
  });
  return { scale, grip: { x: 0, y: hold.grip * disc }, backs, shadow: side === "top" ? shadowOf(backs, h) : null };
}

/** The top hand's shadow, wider than its cards by this and as high as one, `up` its height over the grip. */
const CLOTH = { wide: 1.1, up: 0.42 } as const;

function shadowOf(backs: readonly HeldBack[], h: number): HeldFan["shadow"] {
  const xs = backs.flatMap((back) => back.corners.map(([x]) => x));
  if (xs.length === 0) return null;
  const w = 2 * CLOTH.wide * Math.max(...xs.map(Math.abs));
  return { x: -w / 2, y: -CLOTH.up * h, w, h };
}

/** The light on a back turned by `turn`, `depth` (0 the front, 1 the last) into its hand. */
function lit(turn: number, depth: number, alone: boolean): BackLight {
  const facing = Math.cos(rad(turn - LIGHT_FROM));
  return {
    head: 0.16 * Math.max(0, facing) ** 3,
    foot: alone ? 0.12 : 0.34,
    dark: 0.16 * (1 - facing) + 0.12 * depth,
  };
}

/** Which of a hand's `was` stay when `count` are left: cards leave from its middle. */
export function stayed<T>(was: readonly T[], count: number): T[] {
  const left = was.length - count;
  return Array.from({ length: count }, (_, i) => was[i < count / 2 ? i : i + left]);
}

/** Where each back of `now` stood in the fuller hand `was`: cards leave from its middle, so its front back and its last one are still its ends. */
export function stoodIn(was: HeldFan, now: HeldFan): Pick<HeldBack, "matrix" | "corners">[] {
  return stayed(was.backs, now.backs.length).map((from, i) => {
    const size = from.w / now.backs[i].w;
    return { matrix: from.matrix.map((v, k) => (k < 8 ? v * size : v)), corners: from.corners };
  });
}

/** `share` of the way from `a` to `b`, number by number: near enough for a back closing up by a few degrees, whose matrix and corners both take it. */
export function between(a: readonly number[], b: readonly number[], share: number): number[] {
  "worklet";
  return b.map((v, i) => a[i] + (v - a[i]) * share);
}

/** The furthest any of four corners goes from `a` to `b`. */
export function reachOf(a: readonly (readonly [number, number])[], b: readonly (readonly [number, number])[]): number {
  return Math.max(...b.map(([x, y], i) => Math.hypot(x - a[i][0], y - a[i][1])));
}

/** `lift`: 1 the hand held nearer, below 0 drawn back. `low`: 1 the hand let down, out of the trick. */
export interface HandPose { lift: number; low: number }
export const REST: HandPose = { lift: 0, low: 0 };

/** What a hand held all the way up does: draws this much larger, and no higher, where its player's eyes are; and how far one let down stands lower, in points of the furniture. */
const HELD_UP = { nearer: 0.04, drop: 3 } as const;

/** What a pose does to a hand: scaled about its grip, and moved down the screen. */
export interface HandShift { s: number; dy: number }

/** `u` is one point of the furniture (`keyScale`). */
export function handShift({ lift, low }: HandPose, u: number): HandShift {
  "worklet";
  return { s: 1 + HELD_UP.nearer * lift, dy: HELD_UP.drop * low * u };
}

/** A point of a hand, from its grip, where `shift` draws it. */
export function shifted([x, y]: readonly [number, number], { s, dy }: HandShift): [number, number] {
  "worklet";
  return [x * s, y * s + dy];
}

/** Each back's four corners as the page draws them, from the pile, for a seat whose medal's middle stands at `ring` from it. `gone`: cards that have just left, round whose gap it still stands. */
export function fanCorners(ring: { dx: number; dy: number }, side: OpponentSide, count: number, scale: number, pose: HandPose = REST, gone = 0): [number, number][][] {
  const fan = heldFan(side, count, scale);
  const shift = handShift(pose, keyScale(scale));
  const backs = gone > 0 ? stoodIn(heldFan(side, count + gone, scale), fan) : fan.backs;
  return backs.map((back) => back.corners.map((corner): [number, number] => {
    const [x, y] = shifted(corner, shift);
    return [ring.dx + fan.grip.x + x, ring.dy + fan.grip.y + y];
  }));
}

/** A place in a hand, from the pile, and its turn in degrees. */
export interface FanSlot { x: number; y: number; rot: number }

/** Where the middle of each back of a seat's hand stands, in paint order. */
export function fanSlots(ring: { dx: number; dy: number }, side: OpponentSide, count: number, scale: number): FanSlot[] {
  const { backs } = heldFan(side, count, scale);
  return fanCorners(ring, side, count, scale).map((corners, i) => ({
    x: corners.reduce((sum, [x]) => sum + x, 0) / 4,
    y: corners.reduce((sum, [, y]) => sum + y, 0) / 4,
    rot: backs[i].turn,
  }));
}

/** The middle of what a seat's hand draws, from the pile: where a card it plays, gives or takes leaves or joins it. */
export function fanPoint(ring: { dx: number; dy: number }, dir: OpponentSide, scale: number, count: number, pose?: HandPose, gone = 0): FanSlot {
  // A hand that has just emptied stood as all that left it.
  const all = (count === 0 && gone > 0 ? fanCorners(ring, dir, gone, scale, pose) : fanCorners(ring, dir, Math.max(1, count), scale, pose, gone)).flat();
  const xs = all.map(([x]) => x);
  const ys = all.map(([, y]) => y);
  return { x: (Math.min(...xs) + Math.max(...xs)) / 2, y: (Math.min(...ys) + Math.max(...ys)) / 2, rot: 0 };
}

export interface FanBounds {
  topReach: number;
  topW: number;
  sideReach: number;
  sideFoot: number;
}
const known = new Map<number, FanBounds>();
/** The most cards a seat holds: the widest deal, with the exchange's two on top of it. */
const MOST = 20;

/** The most any count's hand takes in any pose it rests in or passes through, from its seat's own middle: how far down the top hand reaches and how wide it is, how far a side hand reaches inboard and down. */
export function drawnFanBounds(scale: number): FanBounds {
  const cached = known.get(scale);
  if (cached) return cached;
  const counts = [1, MOST];
  const shifts = [REST, { lift: 1, low: 0 }, { lift: 0, low: 1 }].map((pose) => handShift(pose, keyScale(scale)));
  const at = (side: OpponentSide) =>
    counts.flatMap((n) => {
      const { backs, grip } = heldFan(side, n, scale);
      return backs.flatMap((back) => back.corners.flatMap((corner) => shifts.map((shift): [number, number] => {
        const [x, y] = shifted(corner, shift);
        return [grip.x + x, grip.y + y];
      })));
    });
  const [top, left] = [at("top"), at("left")];
  const out = {
    topReach: Math.max(...top.map(([, y]) => y)),
    topW: 2 * Math.max(...top.map(([x]) => Math.abs(x))),
    sideReach: Math.max(...left.map(([x]) => x)),
    sideFoot: Math.max(...left.map(([, y]) => y)),
  };
  known.set(scale, out);
  return out;
}
