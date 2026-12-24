import { Motion } from "../lib/tokens.ts";
import type { FlyDirection } from "./seatLayout.ts";

export interface CardFrom { x: number; y: number; rot: number; scale: number }
export interface CardSlot { x: number; y: number; rot: number }
export interface Pose { x: number; y: number; rot: number; scale: number }

const EASE_POWER = 3;
const LIFT = 24;
const POP = 0.1;
/** The throw height from which cards come down faster than they went up, and the one at which they are slammed. */
const SLAM = { from: 1.3, full: 2.1 };
const MOCKUP_CARD_W = 65.97;
const SLOT_ROT = 1.2;

function timing(catchUp: boolean, native: boolean): { card: number; stagger: number } {
  "worklet";
  if (catchUp) return { card: Motion.throw.catchUpCard, stagger: Motion.throw.catchUpStagger };
  return native ? Motion.nativeThrow : { card: Motion.throw.card, stagger: Motion.throw.stagger };
}

/** When card `i` of a play that touches at `contact` touches itself. */
export function cardLandsMs(contact: number, i: number, n: number, catchUp: boolean, native = false): number {
  "worklet";
  return contact - (n - 1 - i) * timing(catchUp, native).stagger;
}

export function flightEndMs(n: number, catchUp: boolean, native = false): number {
  "worklet";
  const { card, stagger } = timing(catchUp, native);
  return card + (n - 1) * stagger;
}

/** How far card `i` has come, 0 to 1, and how high it stands over the cloth, 1 the top of a plain throw. */
export function flightAir(elapsedMs: number, i: number, catchUp: boolean, native = false, height = 1): { e: number; arc: number } {
  "worklet";
  const { card, stagger } = timing(catchUp, native);
  const k = Math.min(1, Math.max(0, (elapsedMs - i * stagger) / card));
  const e = 1 - Math.pow(1 - k, EASE_POWER);
  const slam = Math.min(1, Math.max(0, (height - SLAM.from) / (SLAM.full - SLAM.from)));
  return { e, arc: height * Math.sin(Math.PI * (e + (k * k - e) * slam)) };
}

/** `height`: how high the play is thrown, 1 a plain throw (`throwHeight`, impact.ts). */
export function flightPose(elapsedMs: number, i: number, n: number, from: CardFrom, to: CardSlot, catchUp: boolean, native = false, height = 1): Pose {
  "worklet";
  const { e, arc } = flightAir(elapsedMs, i, catchUp, native, height);
  return {
    x: from.x + (to.x - from.x) * e,
    y: from.y + (to.y - from.y) * e - LIFT * arc,
    rot: from.rot + (to.rot - from.rot) * e,
    scale: from.scale + (1 - from.scale) * e + POP * arc,
  };
}

export function contactMs(n: number, from: CardFrom[], to: CardSlot[], catchUp: boolean, native = false, height = 1): number {
  "worklet";
  const end = flightEndMs(n, catchUp, native);
  for (let t = 0; t < end; t++) {
    let touching = true;
    for (let i = 0; i < n && touching; i++) {
      const p = flightPose(t, i, n, from[i], to[i], catchUp, native, height);
      touching = Math.hypot(p.x - to[i].x, p.y - to[i].y) <= 1 && Math.abs(p.scale - 1) <= 0.01;
    }
    if (touching) return t;
  }
  return end;
}

/** The turn, in radians, of the outermost card of an `n`-card play. */
function slotTurn(n: number): number {
  "worklet";
  return (((n - 1) / 2) * SLOT_ROT * Math.PI) / 180;
}

/** How far below its slot's centre a card of `n` plays reaches, its outermost card at the turn `pileSlots` gives it. */
export function pileReachBelow(n: number, cardW: number, cardH: number): number {
  "worklet";
  const turn = slotTurn(n);
  return (cardH * Math.cos(turn) + cardW * Math.sin(turn)) / 2;
}

/** A play lies a little toward the seat it came from, its foot turned to it; a wide one turns less, so its ends stay on the cloth. */
const LEAN: Record<FlyDirection, { x: number; y: number; deg: number }> = {
  left: { x: -5, y: 0, deg: 4 },
  right: { x: 5, y: 0, deg: -4 },
  top: { x: 0, y: -4, deg: 0 },
  bottom: { x: 0, y: 3, deg: 0 },
};
const LEAN_PER_CARD = 0.3;

export function leanTo(dir: FlyDirection, slots: CardSlot[], cardW: number): CardSlot[] {
  const { x, y, deg } = LEAN[dir];
  const turn = deg / (1 + LEAN_PER_CARD * (slots.length - 1));
  const r = (turn * Math.PI) / 180;
  const u = cardW / MOCKUP_CARD_W;
  return slots.map((s) => ({ x: x * u + s.x * Math.cos(r) - s.y * Math.sin(r), y: y * u + s.x * Math.sin(r) + s.y * Math.cos(r), rot: s.rot + turn }));
}

/** `roomW` bounds the cards as drawn: the outer two are turned `SLOT_ROT` a step, which takes their corners past their slots. */
export function pileSlots(n: number, cardW: number, roomW: number, cardH: number): CardSlot[] {
  "worklet";
  const wanted = (n <= 2 ? 34 : n <= 4 ? 28 : 24) * (cardW / MOCKUP_CARD_W);
  const turn = slotTurn(n);
  const drawnW = cardW * Math.cos(turn) + cardH * Math.sin(turn);
  const gap = n > 1 ? Math.min(wanted, (roomW - drawnW) / (n - 1)) : 0;
  const out: CardSlot[] = [];
  for (let i = 0; i < n; i++) {
    const c = i - (n - 1) / 2;
    out.push({ x: c * gap, y: 0, rot: c * SLOT_ROT });
  }
  return out;
}
