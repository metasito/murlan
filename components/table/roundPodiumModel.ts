// Where the players stand on the table when a round ends, and how they come there and leave again.
//
// JSX-free, runtime imports relative — docs/agents/checks.md, "Node's TypeScript loader".
import type { Rect, TableLayout } from "../tableLayout.ts";
import { clamp01, eased } from "../../lib/timeline/easing.ts";
import { ROUND_STEPS } from "../../lib/timeline/roundEnding.ts";
import { between, type SeatPose } from "./arrivalModel.ts";

/** In points of the furniture, but where a share of the frame's width is said. */
export const PODIUM = {
  frame: 100,
  /** The round's winner, over the others. */
  lead: 1.3,
  apart: 20,
  teamsApart: 44,
  /** Shares of the frame's width: the frame's height, what of the hat stands over it, and the medal with what of it hangs under the frame. */
  tall: 1.4,
  /** How much higher the winner's plate lifts them. */
  raise: 10,
  hat: 0.03,
  medal: 0.44,
  hangs: 0.5,
  plate: { over: 3, padY: 3, name: 20, points: 28, radius: 10, wide: 18 },
  name: 15,
  total: 24,
  gain: 17,
  /** Over the line, and how high it is whatever the podium's size. */
  lineOver: 5,
  line: 34,
  /** Between a plate and the key that takes the table on. */
  key: 12,
  note: 26,
  /** Kept free inside the cloth's edge. */
  edge: { x: 24, y: 8 },
} as const;

export interface PodiumStand {
  /** The frame's box. */
  frame: Rect;
  medal: Rect;
}

export interface PodiumPlace {
  /** Points of the podium for one of its own. */
  unit: number;
  /** By group and by member, as they were asked for. */
  stands: PodiumStand[][];
  /** Each group's name and points. */
  plates: Rect[];
  /** What the viewer is told, and the vote beside it. */
  line: Rect;
  /** What the table says meanwhile. */
  note: Rect;
}

/** On `cloth`, inside the table's rim. `groups` are how many stand together, in the order the round was finished; the first of the first is its winner. */
export function podiumPlace(layout: Pick<TableLayout, "window" | "frame" | "furniture" | "corners" | "buttons">, cloth: Rect, groups: readonly number[], noteFrom: number): PodiumPlace {
  const { window, frame, furniture, corners, buttons } = layout;
  const P = PODIUM;
  const widthOf = (group: number, at: number) => P.frame * (group === 0 && at === 0 ? P.lead : 1);
  const teams = groups.some((n) => n > 1);
  const apart = teams ? P.teamsApart : P.apart;
  const wide = groups.reduce((sum, n, g) => sum + Array.from({ length: n }, (_, i) => widthOf(g, i)).reduce((a, b) => a + b, 0) + (n - 1) * P.apart, 0) + (groups.length - 1) * apart;
  const lead = P.frame * P.lead;
  const plateH = 2 * P.plate.padY + P.plate.name + P.plate.points;
  const under = lead * P.medal * P.hangs + P.plate.over;
  const tall = lead * (P.hat + P.tall) + P.raise + under + plateH + P.lineOver;
  const lineH = P.line * furniture;
  const from = { x: cloth.x + P.edge.x * furniture, y: cloth.y + P.edge.y * furniture };
  const floor = Math.min(cloth.y + cloth.h, window.height - frame.surplus - frame.bottomPad);
  const room = { w: cloth.w - 2 * P.edge.x * furniture, h: floor - from.y };
  // The key on stands where GIOCA does: the plates end over it, or on this side of it.
  const mid = from.x + room.w / 2;
  const key = buttons.gioca;
  const beside = (key.x > mid ? key.x - mid : mid - key.x - key.w) - P.key * furniture;
  const over = key.y - P.key * furniture - from.y;
  const high = (h: number) => Math.min(furniture, h / tall);
  const above = Math.min(room.w / wide, high(Math.min(room.h - lineH, over)));
  const unit = Math.max(above, Math.min((2 * beside) / (wide + P.plate.wide), high(room.h - lineH)));
  const free = Math.min(room.h - lineH, unit === above ? over : Infinity);
  const top = from.y + Math.max(0, (free - tall * unit) / 2);
  const foot = top + (lead * (P.hat + P.tall) + P.raise) * unit;
  const plateY = foot + under * unit;
  let x = from.x + (room.w - wide * unit) / 2;
  const plates: Rect[] = [];
  const stands = groups.map((n, g) => {
    const start = x;
    const group = Array.from({ length: n }, (_, i): PodiumStand => {
      const w = widthOf(g, i) * unit;
      const m = w * P.medal;
      const at = foot - (g === 0 ? P.raise * unit : 0);
      const one = { frame: { x, y: at - w * P.tall, w, h: w * P.tall }, medal: { x: x + (w - m) / 2, y: at - m * (1 - P.hangs), w: m, h: m } };
      x += w + P.apart * unit;
      return one;
    });
    const w = x - P.apart * unit - start;
    const more = P.plate.wide * unit;
    const step = g === 0 ? P.raise * unit : 0;
    plates.push({ x: start - more / 2, y: plateY - step, w: w + more, h: plateH * unit + step });
    x += (apart - P.apart) * unit;
    return group;
  });
  const lineY = plateY + (plateH + P.lineOver) * unit;
  const half = Math.min(mid - noteFrom, (corners.reactions?.x ?? window.width - frame.tableRight) - mid);
  return {
    unit,
    stands,
    plates,
    line: { x: mid - Math.min(beside, room.w / 2), y: lineY, w: 2 * Math.min(beside, room.w / 2), h: floor - lineY },
    note: { x: mid - half, y: frame.tableTop, w: 2 * half, h: P.note * furniture },
  };
}

const COMES = 380;
const LEAVES = { takes: 300, apart: 35 };
const PRINT = 60;
const STAMP = 300;

/** When the first portrait leaves its seat, in ms of the round's ending: they land as their points count in. */
export const PODIUM_FROM = ROUND_STEPS.gain - COMES;
/** When the last of `players` is back in its seat. */
export function podiumGone(players: number, still: boolean): number {
  return still ? ROUND_STEPS.close + 1 : ROUND_STEPS.close + (players - 1) * LEAVES.apart + LEAVES.takes;
}

/** How far a player has come from the seat to the podium, `order` of them in: 0 is the seat, 1 the podium, past it on the way in. Reduced motion knows only the two. */
export function podiumAt(e: number, order: number, still: boolean): number {
  "worklet";
  const { gain, gainStep, close } = ROUND_STEPS;
  if (still) return e >= 0 && e <= close ? 1 : 0;
  if (e > close) return 1 - eased(clamp01((e - close - order * LEAVES.apart) / LEAVES.takes), "inOutSoft");
  const lands = gain + order * gainStep;
  return eased(clamp01((e - lands + COMES) / COMES), "back");
}

/** The way from a seat to the podium, turning over from the one into the other. */
export function podiumPose(at: number, seat: { x: number; y: number; w: number }, stand: { x: number; y: number; w: number }): SeatPose {
  "worklet";
  return between(1 - clamp01(at), 1 - at, stand, seat);
}

/** ms since the medal of the one who came `order`th began to be stamped on; it is off again before its portrait leaves. */
export function podiumStamp(e: number, order: number, still: boolean): number {
  "worklet";
  const { gain, gainStep, close } = ROUND_STEPS;
  if (still) return e >= 0 && e <= close ? STAMP * 10 : 0;
  return Math.max(0, e - gain - order * gainStep - PRINT);
}

/** How much of the hand the round left the viewer with has slid away: it lies there while the last play is read, and makes way as the first portrait is dealt. */
export function podiumClears(e: number): number {
  "worklet";
  return eased(clamp01((e - PODIUM_FROM) / LEAVES.takes), "in");
}

/** A name and its points: in as the portrait lands, gone as it leaves. */
export function podiumWords(e: number, order: number, still: boolean): number {
  "worklet";
  const { gain, gainStep, close } = ROUND_STEPS;
  if (still) return e >= 0 && e <= close ? 1 : 0;
  return Math.min(clamp01((e - gain - order * gainStep + PRINT) / (2 * PRINT)), 1 - clamp01((e - close) / (2 * PRINT)));
}
