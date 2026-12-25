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

/** How long after one card of a play the next touches. */
export const throwStaggerMs = (catchUp: boolean, native = false): number => timing(catchUp, native).stagger;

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

/** A play lies turned about the pile's middle, its foot to the seat it came from; a wide one turns less, so its ends stay on the cloth. */
const LEAN: Record<FlyDirection, number> = { left: 6, right: -6, top: 0, bottom: 0 };
const LEAN_PER_CARD = 0.3;
/** How far to its side of the table it lies, in shares of a card. Up and down there is no room to spare. */
const TOWARDS: Record<FlyDirection, number> = { left: -0.35, right: 0.35, top: 0, bottom: 0 };

function leanTo(dir: FlyDirection, slots: CardSlot[]): CardSlot[] {
  const turn = LEAN[dir] / (1 + LEAN_PER_CARD * (slots.length - 1));
  const r = (turn * Math.PI) / 180;
  return slots.map((s) => ({ x: s.x * Math.cos(r) - s.y * Math.sin(r), y: s.x * Math.sin(r) + s.y * Math.cos(r), rot: s.rot + turn }));
}

/** Where a play's `n` cards of `cardW` by `cardH` lie on the felt, thrown from `dir`: `at` from the pile's middle, reaching `reach` to either side of that. */
export function fieldSlots(n: number, dir: FlyDirection, cardW: number, cardH: number, roomW: number): { slots: CardSlot[]; at: number; reach: number } {
  const slots = leanTo(dir, pileSlots(n, cardW, roomW, cardH));
  const reach = (slots[n - 1].x - slots[0].x + cardW) / 2;
  const at = Math.sign(TOWARDS[dir]) * Math.min(Math.abs(TOWARDS[dir]) * cardW, Math.max(0, (roomW - (slots[n - 1].x - slots[0].x) - drawnWidth(n, cardW, cardH)) / 2));
  return { slots: slots.map((s) => ({ ...s, x: s.x + at })), at, reach };
}

/** How far the play `over` one reaches past its left side. */
export const reachesPast = (over: { at: number; reach: number }, under: { at: number; reach: number }): number => Math.max(0, under.at - under.reach - (over.at - over.reach));

/** How far over the pile's middle a play of `n` cards reaches, whichever side it was thrown from. */
export function fieldReachAbove(n: number, cardW: number, cardH: number, roomW: number): number {
  const over = ({ y, rot }: CardSlot) => {
    const turn = (Math.abs(rot) * Math.PI) / 180;
    return (cardH * Math.cos(turn) + cardW * Math.sin(turn)) / 2 - y;
  };
  return Math.max(...(["left", "right"] as const).flatMap((dir) => fieldSlots(n, dir, cardW, cardH, roomW).slots.map(over)));
}

/** The beaten play's place beside the one that beat it, in shares of a card, and what a hard landing adds to it: out to the left and never up, where the top seat's hand hangs. */
const BEATEN = { x: 0.3, y: 0.02, deg: 4 };
const KNOCKED = { x: 0.6, y: 0.05, deg: 8 };
const TURN_PER_CARD = 0.2;

/** `under`: 1 lying beaten; `knock`: how far past that it was struck; `beyond`: `reachesPast` of the play over it, in points. */
export function beatenPose(under: number, knock: number, card: { w: number; h: number; n: number; beyond: number }): { x: number; y: number; rot: number } {
  "worklet";
  return {
    x: -under * card.beyond - (under * BEATEN.x + knock * KNOCKED.x) * card.w,
    y: (under * BEATEN.y + knock * KNOCKED.y) * card.h,
    rot: -(under * BEATEN.deg + knock * KNOCKED.deg) / (1 + TURN_PER_CARD * (card.n - 1)),
  };
}

/** What the outer cards of a play of `n` take in width, turned as `pileSlots` turns them. */
function drawnWidth(n: number, cardW: number, cardH: number): number {
  "worklet";
  const turn = slotTurn(n);
  return cardW * Math.cos(turn) + cardH * Math.sin(turn);
}

/** `roomW` bounds the cards as drawn: the outer two are turned `SLOT_ROT` a step, which takes their corners past their slots. */
export function pileSlots(n: number, cardW: number, roomW: number, cardH: number): CardSlot[] {
  "worklet";
  const wanted = (n <= 2 ? 34 : n <= 4 ? 28 : 24) * (cardW / MOCKUP_CARD_W);
  const gap = n > 1 ? Math.min(wanted, (roomW - drawnWidth(n, cardW, cardH)) / (n - 1)) : 0;
  const out: CardSlot[] = [];
  for (let i = 0; i < n; i++) {
    const c = i - (n - 1) / 2;
    out.push({ x: c * gap, y: 0, rot: c * SLOT_ROT });
  }
  return out;
}
