// Where the players stand on the table when a round ends, and how they come there and leave again.
//
// JSX-free, runtime imports relative — docs/agents/checks.md, "Node's TypeScript loader".
import { FRAME_TALL } from "../parts/frameModel.ts";
import { fitSize } from "../nameFit.ts";
import { CLEAR } from "../seatLayout.ts";
import { tableFontSize } from "../cardFaceModel.ts";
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
  /** How much higher the winner stands, on a plate that much taller at its top and at its foot. */
  raise: 6,
  /** Shares of the frame's width: what of the hat stands over it, and the medal with what of it hangs under the frame. */
  hat: 0.03,
  medal: 0.44,
  hangs: 0.5,
  plate: { over: 3, padY: 3, name: 20, points: 28, radius: 10, wide: 18 },
  name: 15,
  /** What the round brought, and beside it what that makes of what is played for. */
  gain: 25,
  total: 14,
  /** Between a plate and the key that takes the table on. */
  key: 12,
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
  /** What the table says meanwhile: in the head row, or where that is too narrow for it, over the players. */
  note: Rect;
  noteUnder: Rect;
}

/** One player, or partners side by side: how wide each one's frame is, and whether they stand raised over the others. */
export interface RowGroup { frames: readonly number[]; leads: boolean }

const rowApart = (row: readonly RowGroup[]) => (row.some(({ frames }) => frames.length > 1) ? PODIUM.teamsApart : PODIUM.apart);
const widest = (row: readonly RowGroup[]) => Math.max(...row.flatMap(({ frames }) => frames));
const plateTall = (names: number) => 2 * PODIUM.plate.padY + names + PODIUM.plate.points;
const under = (row: readonly RowGroup[]) => widest(row) * PODIUM.medal * PODIUM.hangs + PODIUM.plate.over;

export const rowWide = (row: readonly RowGroup[]): number =>
  row.reduce((sum, { frames }) => sum + frames.reduce((a, b) => a + b, 0) + (frames.length - 1) * PODIUM.apart, 0) + (row.length - 1) * rowApart(row);
/** `names`: how tall the names stand on the plates. */
export const rowTall = (row: readonly RowGroup[], names: number = PODIUM.plate.name): number => widest(row) * (PODIUM.hat + FRAME_TALL) + 2 * PODIUM.raise + under(row) + plateTall(names);

export interface NameSet {
  size: number;
  lines: readonly string[];
  /** How tall the lines stand. */
  tall: number;
}

export const NAME = { lead: 1.2, apart: 7, dot: 9 } as const;
/** What a name is not set under: on one line, before it takes a second, and then before a third. */
const NAME_LEAST = [12, 10];
/** A name's width in shares of its size: a letter's, and what a capital or a figure adds, and an M or a W. */
const INK = { letter: 0.56, tall: 0.1, wide: 0.25 };
const inked = (name: string) => name.length * INK.letter + name.replace(/[^A-Z\d]/g, "").length * INK.tall + name.replace(/[^MW]/gi, "").length * INK.wide;
/** How far from where it would part evenly a name is parted after a `_` instead. */
const NEAR = [0, -1, 1, -2, 2];

/** `name` in `parts` lines. */
export function parted(name: string, parts: number): string[] {
  if (parts === 1) return [name];
  const even = Math.ceil(name.length / parts);
  const at = even + (NEAR.find((by) => name[even + by - 1] === "_") ?? 0);
  return [name.slice(0, at), ...parted(name.slice(at), parts - 1)];
}

/** `names` on one line, the longest shortened until it `fits`, so that none of them is cut away for another. */
function shared(names: readonly string[], fits: (line: string) => boolean): string {
  let kept = names.map((name) => name.length);
  const line = () => names.map((name, i) => (kept[i] < name.length ? `${name.slice(0, kept[i])}…` : name)).join(" · ");
  while (!fits(line()) && Math.max(...kept) > 1) {
    const longest = kept.indexOf(Math.max(...kept));
    kept = kept.map((n, i) => (i === longest ? n - 1 : n));
  }
  return line();
}

/** `names` whole on a plate `w` wide: partners together or a line each, smaller first, and in up to `most` parts before too small to read. With one part alone it is cut there, partners' names each at their own end. */
export function nameSet(names: readonly string[], w: number, u: number, team: boolean, most = 3): NameSet {
  const room = w - ((PODIUM.plate.wide * 2) / 3 + (team ? NAME.apart + NAME.dot : 0)) * u;
  const full = tableFontSize(PODIUM.name, u);
  const fits = (line: string) => fitSize(1, room, { letter: inked(line), least: 0, full });
  const set = (all: readonly string[], parts: number): NameSet => {
    const size = Math.min(...all.map((name) => Math.min(...parted(name, parts).map(fits))));
    const lines = all.flatMap((name) => (fits(name) >= size ? [name] : parted(name, parts)));
    return { size, lines, tall: Math.max(PODIUM.plate.name * u, lines.length * size * NAME.lead) };
  };
  const together = set([names.join(" · ")], 1);
  if (most === 1) {
    const size = Math.max(together.size, Math.min(full, NAME_LEAST[1]));
    return { ...together, size, lines: names.length > 1 ? [shared(names, (line) => fits(line) >= size)] : together.lines };
  }
  if (together.size >= Math.min(full, NAME_LEAST[0])) return together;
  const tries = Array.from({ length: most }, (_, i) => set(names, i + 1));
  return tries.find(({ size }, i) => size >= Math.min(full, NAME_LEAST[i] ?? 0)) ?? together;
}

/** The players of a round's end and of a match's, on one line from `left`, their hats under `top`, each group over its plate. */
export function layRow(row: readonly RowGroup[], unit: number, left: number, top: number, names: number = PODIUM.plate.name): Pick<PodiumPlace, "stands" | "plates"> {
  const P = PODIUM;
  const foot = top + (widest(row) * (P.hat + FRAME_TALL) + P.raise) * unit;
  const plateY = foot + under(row) * unit;
  let x = left;
  const plates: Rect[] = [];
  const stands = row.map(({ frames, leads }) => {
    const start = x;
    const up = leads ? P.raise * unit : 0;
    const group = frames.map((frame): PodiumStand => {
      const w = frame * unit;
      const m = w * P.medal;
      const at = foot - up;
      const one = { frame: { x, y: at - w * FRAME_TALL, w, h: w * FRAME_TALL }, medal: { x: x + (w - m) / 2, y: at - m * (1 - P.hangs), w: m, h: m } };
      x += w + P.apart * unit;
      return one;
    });
    const w = x - P.apart * unit - start;
    const more = P.plate.wide * unit;
    plates.push({ x: start - more / 2, y: plateY - up, w: w + more, h: plateTall(names) * unit + 2 * up });
    x += (rowApart(row) - P.apart) * unit;
    return group;
  });
  return { stands, plates };
}

/** On `cloth`, inside the table's rim. `groups` are how many stand together, in the order the round was finished; the first of the first is its winner. Without the key that takes the table on, not `keyed`, all of the cloth is theirs. */
export function podiumPlace(layout: Pick<TableLayout, "window" | "frame" | "furniture" | "corners" | "buttons" | "topRow">, cloth: Rect, groups: readonly number[], noteFrom: number, keyed = true): PodiumPlace {
  const { window, frame, furniture, corners, buttons, topRow } = layout;
  const P = PODIUM;
  const row = groups.map((n, g) => ({ frames: Array.from({ length: n }, (_, i) => P.frame * (g === 0 && i === 0 ? P.lead : 1)), leads: g === 0 }));
  const wide = rowWide(row);
  const tall = rowTall(row);
  const from = { x: cloth.x + P.edge.x * furniture, y: cloth.y + P.edge.y * furniture };
  const floor = Math.min(cloth.y + cloth.h, window.height - frame.surplus - frame.bottomPad);
  const room = { w: cloth.w - 2 * P.edge.x * furniture, h: floor - P.edge.y * furniture - from.y };
  // The key on stands where GIOCA does: the plates end over it, or on this side of it.
  const mid = from.x + room.w / 2;
  const key = buttons.gioca;
  const beside = (key.x > mid ? key.x - mid : mid - key.x - key.w) - P.key * furniture;
  const over = keyed ? key.y - P.key * furniture - from.y : room.h;
  const high = (h: number) => Math.min(furniture, h / tall);
  const above = Math.min(room.w / wide, high(Math.min(room.h, over)));
  const unit = Math.max(above, Math.min(room.w / wide, (2 * beside) / (wide + P.plate.wide), high(room.h)));
  const free = unit === above ? Math.min(room.h, over) : room.h;
  const top = from.y + Math.max(0, (free - tall * unit) / 2);
  const { stands, plates } = layRow(row, unit, from.x + (room.w - wide * unit) / 2, top);
  const half = Math.min(mid - noteFrom, (corners.reactions?.x ?? window.width - frame.tableRight) - mid) - CLEAR.apart * furniture;
  const glass = Math.min(mid - frame.leftPad, window.width - frame.rightPad - mid) - CLEAR.edge;
  const rowFoot = topRow.y + topRow.h + CLEAR.apart * furniture;
  const heads = Math.min(...stands.flat().map((s) => s.frame.y - s.frame.w * P.hat)) - CLEAR.apart * furniture;
  return {
    unit,
    stands,
    plates,
    note: { x: mid - half, y: topRow.y, w: 2 * half, h: topRow.h },
    noteUnder: { x: mid - glass, y: rowFoot, w: 2 * glass, h: heads - rowFoot },
  };
}

const COMES = 380;
const LEAVES = { takes: 300, apart: 35 };
const PRINT = 60;
const STAMP = 300;

/** When the first portrait leaves its seat, in ms of the round's ending: they land as their points count in. */
export const PODIUM_FROM = ROUND_STEPS.gain - COMES;
/** When the one who came `order`th stands on the podium. */
export function podiumLands(order: number): number {
  "worklet";
  return ROUND_STEPS.gain + order * ROUND_STEPS.gainStep;
}
/** When the last of `players` is back in its seat. */
export function podiumGone(players: number, still: boolean): number {
  return still ? ROUND_STEPS.close + 1 : ROUND_STEPS.close + (players - 1) * LEAVES.apart + LEAVES.takes;
}

/** How far a player has come from the seat to the podium, `order` of them in: 0 is the seat, 1 the podium, past it on the way in. Reduced motion knows only the two. */
export function podiumAt(e: number, order: number, still: boolean): number {
  "worklet";
  const { close } = ROUND_STEPS;
  if (still) return e >= 0 && e <= close ? 1 : 0;
  if (e > close) return 1 - eased(clamp01((e - close - order * LEAVES.apart) / LEAVES.takes), "inOutSoft");
  return eased(clamp01((e - podiumLands(order) + COMES) / COMES), "back");
}

/** The way from a seat to the podium, turning over from the one into the other. */
export function podiumPose(at: number, seat: { x: number; y: number; w: number }, stand: { x: number; y: number; w: number }): SeatPose {
  "worklet";
  return between(1 - clamp01(at), 1 - at, stand, seat);
}

/** ms since the medal of the one who came `order`th began to be stamped on; it is off again before its portrait leaves. */
export function podiumStamp(e: number, order: number, still: boolean): number {
  "worklet";
  const { close } = ROUND_STEPS;
  if (still) return e >= 0 && e <= close ? STAMP * 10 : 0;
  return Math.max(0, e - podiumLands(order) - PRINT);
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
