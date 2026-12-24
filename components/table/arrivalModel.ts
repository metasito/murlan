// The room a table is set in giving way to the table: what the room hands over, and where everything
// stands on the way down.
//
// JSX-free, runtime imports relative — docs/agents/checks.md, "Node's TypeScript loader".
import type { HomeMode } from "@/components/homeMenuModel";
import { eased } from "../../lib/timeline/easing.ts";
import { CAMERA_MS } from "../parts/camera.ts";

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
let coming: { arrival: TableArrival; at: number } | null = null;

/** The room's side: called right before the table's route opens. */
export function bringToTable(arrival: TableArrival): void {
  coming = { arrival, at: performance.now() };
}

/** The table's side: the room it comes out of, or null for one opened by its address, a resume or a rejoin. */
export function takeArrival(): TableArrival | null {
  const from = coming;
  coming = null;
  return from !== null && performance.now() - from.at < FRESH_FOR ? from.arrival : null;
}

export const ARRIVAL_FOR = CAMERA_MS.in;

const clamp01 = (v: number) => {
  "worklet";
  return Math.min(1, Math.max(0, v));
};
const mix = (a: number, b: number, k: number) => {
  "worklet";
  return a + (b - a) * k;
};
const along = (clock: number, from: number, to: number) => {
  "worklet";
  return clamp01((clock - from) / (to - from));
};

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

const SEAT = { from: 50, apart: 45, takes: 450, hop: 26 };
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
export function turnStyle(pose: SeatPose, side: "medal" | "portrait", seat: { x: number; y: number }, at: { x: number; y: number; w: number }) {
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
  const raw = along(clock, start, start + SEAT.takes);
  return between(raw, eased(raw, "inOutSoft"), from, to);
}

const DROP = { from: 380, to: 620 };

/** What hangs from the window's top edge comes down into place last, a little past it and back. */
export function hung(clock: number): number {
  "worklet";
  return eased(along(clock, DROP.from, DROP.to), "back");
}
