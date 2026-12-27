// The room a table is set in giving way to the table: what the room hands over, and where everything
// stands on the way down.
//
// JSX-free, runtime imports relative — docs/agents/checks.md, "Node's TypeScript loader".
import type { HomeMode } from "@/components/homeMenuModel";
import type { Op } from "../../lib/flatMatrix.ts";
import { along, eased, mix } from "../../lib/timeline/easing.ts";
import { CAMERA_MS, FLOWN_MS } from "../parts/camera.ts";

/** A portrait's place in the room, in window points: its frame's top left corner and its width. */
export interface PortraitPlace {
  x: number;
  y: number;
  w: number;
}

export interface TableArrival {
  mode: HomeMode;
  /** By seat index; null for a seat nobody was seen in. */
  seats: readonly (PortraitPlace | null)[];
}

/** A table that opens later than this after its room let go was not opened by it. */
const FRESH_FOR = 1500;
let coming: { arrival: TableArrival; until: number } | null = null;

/** The room's side: called right before the table's route opens. */
export function bringToTable(arrival: TableArrival): void {
  coming = { arrival, until: performance.now() + FRESH_FOR };
}

/** The table's side: the room it comes out of, or null for one opened by its address, a resume or a rejoin. Only read, for a first render may be thrown away and done again, each within that time of the last; `takeArrival` clears it. */
export function awaitedArrival(): TableArrival | null {
  if (coming === null || performance.now() >= coming.until) return null;
  coming.until = performance.now() + FRESH_FOR;
  return coming.arrival;
}

/** The same, once. */
export function takeArrival(): TableArrival | null {
  const from = awaitedArrival();
  coming = null;
  return from;
}

export const ARRIVAL_FOR = CAMERA_MS.in;
/** How much of that goes by in one millisecond: the way down is flown as fast as the way in. */
export const ARRIVAL_PACE = CAMERA_MS.in / FLOWN_MS.in;

const LOOK_DOWN = { from: 0, to: 520 };
/** The room leaves upwards by this share of the window and grows, the table comes from below by that one, leaning away. */
const ROOM = { up: 1.02, grow: 0.3 };
const TABLE = { below: 0.86, grow: 0.16, lean: 42 };

/** How far the camera has looked down from the room onto the table. */
export function lookedDown(clock: number): number {
  "worklet";
  return eased(along(clock, LOOK_DOWN.from, LOOK_DOWN.to), "inOutSoft");
}

/** The room with the camera `k` of the way down from it to the table. */
export function roomPose(k: number, height: number): { y: number; scale: number } {
  "worklet";
  return { y: -ROOM.up * height * k, scale: 1 + ROOM.grow * k };
}

export function tablePose(k: number, height: number): { y: number; scale: number; lean: number } {
  "worklet";
  const left = 1 - k;
  return { y: TABLE.below * height * left, scale: 1 + TABLE.grow * left, lean: TABLE.lean * left };
}

/** Nobody lets go before the camera is past half its way, and all sit down together. */
const SEAT = { from: 262, apart: 18, sits: 600, hop: 26 };
const EDGE = 90;
/** Half way there a portrait has turned to its edge, and what turns on from there is the seat. */
const TURNS = 0.5;

export interface SeatPose {
  /** What is still to go to the seat's own middle. */
  dx: number;
  dy: number;
  /** In portrait widths, and in medal widths. */
  portrait: number;
  medal: number;
  turn: number;
  /** The seat has taken over from the portrait. */
  seated: boolean;
}

/** A portrait at `from` turning over into the medal at `to`: `raw` is the share of the way gone in time, `k` in place. */
export function between(raw: number, k: number, from: { x: number; y: number; w: number }, to: { x: number; y: number; w: number }): SeatPose {
  "worklet";
  const w = mix(from.w, to.w, k);
  const seated = raw >= TURNS;
  return {
    dx: (from.x - to.x) * (1 - k),
    dy: (from.y - to.y) * (1 - k) - SEAT.hop * Math.sin(Math.PI * k),
    portrait: w / from.w,
    medal: w / to.w,
    turn: seated ? -EDGE * (1 - (raw - TURNS) / (1 - TURNS)) : EDGE * (raw / TURNS),
    seated,
  };
}

/** In widths of what turns. */
const TURN_PERSPECTIVE = 7;

/** One side of the turn as it is drawn from where it stands itself, `at`: the seat's medal at `seat`, or the portrait. */
export function turnStyle(pose: SeatPose, side: "medal" | "portrait", seat: { x: number; y: number }, at: { x: number; y: number; w: number }): { opacity: number; transform: Op[] } {
  "worklet";
  return {
    opacity: pose.seated === (side === "medal") ? 1 : 0,
    transform: [
      { translateX: seat.x + pose.dx - at.x },
      { translateY: seat.y + pose.dy - at.y },
      { perspective: at.w * TURN_PERSPECTIVE },
      { rotateY: `${pose.turn}deg` },
      { scale: pose[side] },
    ],
  };
}

/** One player on the way from a portrait in the room to a medal at the table, `order` of them on. */
export function seatPose(clock: number, order: number, from: { x: number; y: number; w: number }, to: { x: number; y: number; w: number }): SeatPose {
  "worklet";
  const start = SEAT.from + order * SEAT.apart;
  const raw = along(clock, start, SEAT.sits);
  return between(raw, eased(raw, "inOutSoft"), from, to);
}

const WORDS_FOR = 120;

/** How far everything that is written on the table or stands at its edge has come: last, together and in its place. */
export function written(clock: number): number {
  "worklet";
  return along(clock, ARRIVAL_FOR - WORDS_FOR, ARRIVAL_FOR);
}
