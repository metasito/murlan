// A seat's hand of backs, held like a real fan: pinched at one grip at its foot, opening at the top,
// tilted back, curled round and lit by the lamp. The settings are the owner's, in the terms of their mockup (#2192).
//
// JSX-free, runtime imports relative — docs/agents/checks.md, "Node's TypeScript loader".

import { CARD_BACK_H, CARD_BACK_W } from "./cardFaceModel.ts";
import { drawnDisc, type OpponentSide } from "./seatLayout.ts";

/** The mockup's "Copy settings" object, its keys and meaning unchanged. */
export interface FanSettings {
  v: 3;
  cards: number;
  rotateX: number;
  rotateY: number;
  rotateZ: number;
  spread: number;
  wrap: number;
  distance: number;
  cardH: number;
  arc: number;
  perspective: number;
  stagger: boolean;
  seatCam: boolean;
  mirror: boolean;
  shadow: boolean;
  light: boolean;
  back: string;
  shape: "game" | "poker";
}

/**
 * The owner's fan, as the mockup copies it out. A small `arc` is what makes the cards look thin: their feet meet in one
 * pinch, where feet spread along an arc read as a thick stack. `distance` follows from that pinch, so a new set may need it
 * worked out again (`tests/ui-rules/fanSize.test.ts`). `cards`, `stagger`, `back` and `shape` set the mockup's demo table
 * only: a seat draws its real count, as the game's own card back (`cardFaceModel.ts`), in the art its player chose.
 */
export const FAN: FanSettings = {"v":3,"cards":13,"rotateX":48,"rotateY":0,"rotateZ":0,"spread":92,"wrap":-30,"distance":48,"cardH":48,"arc":14,"perspective":570,"stagger":true,"seatCam":true,"mirror":true,"shadow":true,"light":true,"back":"zaffiro","shape":"game"};

/**
 * Every seat's cards at this share of `FAN`'s size, held as far out and lit and turned the same. The round's result note,
 * which needs its room under the side hands on every phone, caps it just above this (`tests/ui-rules/fanSize.test.ts`).
 */
export const FAN_SIZE = 0.85;

// The mockup's own table, in its points (a scale-1 table's): where the camera and the grip are measured from.
const PILE = { x: 422, y: 176 };
const RING: Record<OpponentSide, { x: number; y: number }> = { top: { x: 422, y: 64 }, left: { x: 112, y: 168 }, right: { x: 732, y: 168 } };
/** Where the hand pinches the cards, as a share of a card's height up from its foot. */
const GRIP = 0.13;
/** The count a full hand opens to `spread` at, and how far past its share of it a short hand's cards may open. */
const FULL = 13;
const OPEN = 1.5;

/** A quarter turn per side, so one hand serves all three seats; left and right are mirrored by `FAN.mirror`. */
export const FAN_TURN: Record<OpponentSide, number> = { top: 0, left: -90, right: 90 };

type Vec3 = [number, number, number];
const norm = (v: Vec3): Vec3 => {
  const l = Math.hypot(...v);
  return [v[0] / l, v[1] / l, v[2] / l];
};
/** The lamp above the pile, in a seat's own frame. */
const LAMP = norm([0, 0.55, 1]);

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

/** The angle between neighbours: a short hand opens wider per card, never past `OPEN` times its share of a full hand. */
function cardStep(n: number): number {
  return n < 2 ? 0 : Math.min((FAN.spread / (FULL - 1)) * OPEN, FAN.spread / (n - 1));
}

/** Toward the pile from a seat's ring on the mockup's table: the line its grip stands out along, and how far the pile is. */
function towardPile(side: OpponentSide): { x: number; y: number; to: number } {
  const r = RING[side];
  const [dx, dy] = [PILE.x - r.x, PILE.y - r.y];
  const to = Math.hypot(dx, dy);
  return { x: dx / to, y: dy / to, to };
}

/** The lamp on one back, as strengths laid over its art: its light at the top, and how dark it falls at the top and at the foot. */
export interface BackLight {
  lit: number;
  top: number;
  foot: number;
}

/**
 * The next back's shade on this one, in the box above the grip: a gradient at `angle` (deg), clear until `from` and
 * full at `to`. Clear at the grip and deepest at the top, as the gap between two thin cards pinched together opens.
 */
export interface BackCast {
  angle: number;
  from: number;
  to: number;
}

/** One back as drawn, in paint order: `matrix` turns its `w` × `h` box about `origin`, its grip, which stands on the hand's grip. */
export interface HeldBack {
  w: number;
  h: number;
  origin: { x: number; y: number };
  matrix: number[];
  /** Its four corners as the page draws them, from the hand's grip, clockwise from the top left. */
  corners: [number, number][];
  light: BackLight | null;
  /** Null on the front back, which nothing lies over. */
  cast: BackCast | null;
}

export interface HeldFan {
  /** From the seat's ring centre to the hand's grip. */
  grip: { x: number; y: number };
  backs: HeldBack[];
  /** The right seat's hand is the left's in a mirror: its edge light and cast fall the other way. */
  mirrored: boolean;
  /** The shadow under the grip, an ellipse this wide and tall; null where `FAN.shadow` is off. */
  contact: { w: number; h: number } | null;
}

/**
 * A seat's hand of `count` backs at the table's `scale`. Each back carries its whole chain, the
 * camera, the hand's hold and its own place in the hand, because React Native has no `preserve-3d`:
 * a back is a flat view with one 3D transform, and backs are painted in the hand's own order.
 */
export function heldFan(side: OpponentSide, count: number, scale: number): HeldFan {
  const [table, size] = [scale, scale * FAN_SIZE];
  const mirrored = FAN.mirror && side === "right";
  const sign = mirrored ? -1 : 1;
  const way = towardPile(side);
  const distance = FAN.distance * table;
  const h = FAN.cardH * size;
  const w = h * (CARD_BACK_W(1) / CARD_BACK_H(1));
  const g = h * GRIP;
  const camera = ((FAN.seatCam ? towardPile("top").to : way.to) - FAN.distance) * table;
  const raise = FAN.cardH * GRIP * Math.sin(rad(FAN.rotateX)) * size + 0.5 * table;
  const hold = chain(rotateX(-FAN.rotateX), rotateY(sign * FAN.rotateY), rotateZ(sign * FAN.rotateZ));
  const view = chain(rotateZ(FAN_TURN[side]), translate(0, camera), perspective(FAN.perspective * size), translate(0, -camera), translate(0, 0, raise), hold);
  const n = Math.max(0, count);
  const step = cardStep(n);
  const half = ((n - 1) / 2) * step || 1;
  const box: [number, number][] = [[-w / 2, -(h - g)], [w / 2, -(h - g)], [w / 2, g], [-w / 2, g]];
  const cast = castOn(w, h, step, FAN.arc * size);
  const backs = Array.from({ length: n }, (_, i): HeldBack => {
    const t = (i - (n - 1) / 2) * step;
    const phi = -FAN.wrap * (t / Math.max(half, step * 6));
    const gx = FAN.arc * size * Math.sin(rad(t));
    const gy = FAN.arc * size * (1 - Math.cos(rad(t)));
    const gz = -Math.abs(gx) * Math.sin(rad(phi)) * Math.sign(t);
    const turn = chain(rotateY(phi), rotateZ(t));
    const matrix = chain(view, translate(gx, gy, gz), turn);
    const depth = n < 2 ? 0 : (mirrored ? i : n - 1 - i) / (n - 1);
    return { w, h, origin: { x: w / 2, y: h - g }, matrix, corners: box.map(([x, y]) => project(matrix, x, y)), light: FAN.light ? lit(mul(hold, turn), depth) : null, cast: (mirrored ? i === 0 : i === n - 1) ? null : { ...cast, angle: mirrored ? 360 - cast.angle : cast.angle } };
  });
  if (mirrored) backs.reverse();
  return { grip: { x: way.x * distance, y: way.y * distance }, backs, mirrored, contact: FAN.shadow ? side === "top" ? { w: w * 1.2, h: w } : { w: w * 1.1, h: w * 0.4 } : null };
}

/** How far a back's shade on the one under it takes to deepen, as a share of a card's height. */
const CAST = 0.11;

/** The shade of a back's free edge, `step` degrees on, over the back under it: leaning off that edge by just enough to be clear at the grip. */
function castOn(w: number, h: number, step: number, arc: number): BackCast {
  const [up, soft] = [h * (1 - GRIP), h * CAST];
  const lean = rad(step) - Math.atan(soft / up);
  const [dx, dy] = [Math.cos(lean), Math.sin(lean)];
  // Where the next back's edge crosses the grip's height, from the middle of this back's box above the grip.
  const x = -(w / 2) * Math.cos(rad(step)) + arc * Math.sin(rad(step));
  const y = -(w / 2) * Math.sin(rad(step)) - arc * Math.cos(rad(step)) + arc + up / 2;
  const from = (Math.abs(w * dx) + Math.abs(up * dy)) / 2 + x * dx + y * dy;
  return { angle: 90 + step - (Math.atan(soft / up) * 180) / Math.PI, from, to: from + soft };
}

/**
 * The lamp above the pile, on a back facing it by `diffuse` and `depth` (0 the front, 1 the last) into the hand. It mostly takes light
 * away: a back is its own art where the lamp reaches it, and brighter than that is another colour.
 */
function lit(turned: M4, depth: number): BackLight {
  const diffuse = Math.max(0, turned[8] * LAMP[0] + turned[9] * LAMP[1] + turned[10] * LAMP[2]);
  const top = 0.1 * (1 - diffuse) + 0.13 * depth;
  return { lit: 0.06 * diffuse * (1 - depth), top, foot: top + 0.05 + 0.11 * depth };
}

/** `lift`: 1 the cards stood up toward the eye, below 0 laid back. `open`: the share of its spread the hand stands open. */
export interface HandPose { lift: number; open: number }
export const REST: HandPose = { lift: 0, open: 1 };

/** How much longer a hand stood all the way up draws. */
const TALLER = 0.12;

/** What a pose does to a hand: scaled along each axis about its grip, which never moves. */
export interface HandStretch { sx: number; sy: number }

/**
 * A hand stands up along the line to the pile and opens across it, from the pinch that holds it. Never wider than at rest: a
 * side hand has under a point to spare between its name and the seat's foot on the narrowest phones.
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
const CURVE = 133;

/**
 * The most any count's hand takes, from its ring's centre: how far the top hand reaches toward the
 * pile and how wide it is, a side hand's height about its ring and how far it reaches inboard. From
 * `FULL` cards on, a hand only draws more points of one curve, which `CURVE` backs sample to within
 * a hundredth of a point.
 */
export function drawnFanBounds(scale: number): FanBounds {
  const cached = known.get(scale);
  if (cached) return cached;
  const counts = [...Array.from({ length: FULL }, (_, i) => i + 1), CURVE];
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

/** Per point of scale: how far below the top ring the side rings stand, and how far inboard of a side ring the pile's row may reach. */
const SIDE_DROP = 99.29571108748024;
const SIDE_REACH = 66.14076512658735;

/**
 * The room the table gives a seat's hand, from its ring's centre; everything around a seat is placed from this. The side
 * rings keep their places whatever the hands' size: a taller side hand takes its room from the top band's, which holds more
 * than the top hand reaches (`tests/ui-rules/fanSize.test.ts`).
 */
export function fanRoom(scale: number): FanBounds {
  const { topW, sideH } = drawnFanBounds(scale);
  return { topReach: SIDE_DROP * scale - sideH / 2, topW, sideH, sideReach: SIDE_REACH * scale };
}

/** How far a side seat's hand stands above its ring's top, which its name and badges must clear; the top seat's hand hangs below. */
export function seatLabelRise(side: OpponentSide, scale: number): number {
  return side === "top" ? 0 : Math.max(0, (fanRoom(scale).sideH - drawnDisc(scale)) / 2);
}
