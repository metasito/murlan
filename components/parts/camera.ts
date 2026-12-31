// The one camera: how long it takes to go into a card or back out of it, and when each thing on
// either side of the glass moves while it does.
//
// JSX-free, runtime imports relative — docs/agents/checks.md, "Node's TypeScript loader".
import type { SharedValue } from "react-native-reanimated";
import { along, eased, type Curve } from "../../lib/timeline/easing.ts";

/** The way in and the way out, as their beats below are written, how long the front card first draws back, long enough for what has just been put up to be drawn, and the least a turn on the way in takes.
 * `handOver`: on an iPhone the room's own screen and home's copy of it stand one over the other for this long, whichever is on its way: they are the same picture, and a new view there is given its pictures only once it is on the screen. */
export const CAMERA_MS = { in: 640, out: 520, pull: 130, drawn: 17, turn: 160, handOver: 90 } as const;
/** How long the way in is really flown, whichever card is taken: one that waits comes to the front in the first part of it. Longer than this and a room is felt as something to wait for. `table` is the way to a table there already, whose own picture comes over the end of it; `down` is the room lying down into its table. */
export const FLOWN_MS = { in: 430, front: 240, table: 240, down: 700 } as const;
/** The same flight to a small page (components/PageRoom.tsx), which has less to show: the whole of it runs in this long. */
export const PAGE_MS = { in: 360, out: 280 } as const;

/** A way in turned round goes on for a moment at the speed it had, so that the camera swings round instead of jolting. The curve's two handles. */
export const TURNS = [0.3, -0.3, 0.6, 1] as const;
/** How long it is flown back after `gone` of the `ms` the whole way in takes, where the whole way out takes `out`. */
export const turnMs = (gone: number, ms: number, out: number): number => Math.max(CAMERA_MS.turn, Math.min(1, gone / ms) * out);

type Span = readonly [from: number, to: number, curve: Curve];

/**
 * What moves, and when, in the milliseconds of the way in and of the way out. All that stands in a room is gone before the
 * room has closed over it on the way out, but for the `hero`, who is home's own figure. The last eight are a page's: its floor comes over home's own as the flight starts; the words
 * it goes past are hushed before its own can be read, and the other way round on the way back, where its things sink away
 * whole before they are no longer `seen`. Its one card is a `lift` where a press says from where, and a `card` where none does.
 */
const IN = {
  dolly: [60, 520, "inOutSoft"],
  home: [0, 280, "in"],
  others: [40, 400, "in"],
  room: [215, 430, "inOutSoft"],
  title: [40, 500, "inOut"],
  action: [240, 580, "inOut"],
  seat0: [190, 600, "inOut"],
  seat1: [110, 540, "inOutSoft"],
  seat2: [150, 600, "inOutSoft"],
  seat3: [180, 640, "inOutSoft"],
  hero: [110, 540, "inOutSoft"],
  frames: [170, 400, "inOutSoft"],
  words: [470, 610, "out"],
  row0: [390, 610, "back"],
  row1: [405, 625, "back"],
  row2: [420, 640, "back"],
  back: [390, 600, "back"],
  floor: [60, 400, "linear"],
  aside: [0, 330, "in"],
  hush: [0, 170, "linear"],
  head: [170, 420, "out"],
  thing: [190, 500, "out"],
  board: [250, 600, "back"],
  card: [170, 440, "out"],
  lift: [0, 480, "out"],
  seen: [0, 1, "linear"],
} as const satisfies Record<string, Span>;

export type Beat = keyof typeof IN;

const OUT: Record<Beat, Span> = {
  dolly: [40, 380, "out"],
  home: [190, 480, "outLong"],
  others: [150, 470, "outLong"],
  room: [40, 220, "inOutSoft"],
  title: [0, 360, "inOut"],
  action: [0, 240, "inOut"],
  seat0: [0, 150, "inOutSoft"],
  seat1: [0, 180, "inOutSoft"],
  seat2: [10, 190, "inOutSoft"],
  seat3: [20, 200, "inOutSoft"],
  hero: [30, 380, "out"],
  frames: [20, 170, "inOutSoft"],
  words: [0, 60, "linear"],
  row0: [20, 130, "inOutSoft"],
  row1: [10, 120, "inOutSoft"],
  row2: [0, 110, "inOutSoft"],
  back: [0, 110, "inOutSoft"],
  floor: [30, 330, "linear"],
  aside: [290, 505, "outLong"],
  hush: [330, 505, "out"],
  head: [0, 380, "inOutSoft"],
  thing: [0, 380, "inOutSoft"],
  board: [0, 380, "inOutSoft"],
  card: [190, 500, "inOutSoft"],
  lift: [170, 500, "inOutSoft"],
  seen: [170, 310, "linear"],
};

export type Bound = "room" | "table" | "page";

/** One flight. `heading` is 1 on the way into the room and -1 on the way out; `clock` is the milliseconds gone. */
export interface Flight {
  clock: SharedValue<number>;
  heading: SharedValue<1 | -1>;
  /** Into the front card, which its room then draws or which is only passed through on the way to a table; or past everything to a page. */
  to: SharedValue<Bound>;
  /** How many cards home's hand is turned by, for a room: a card that waited is still on its way to the front as the camera sets off. */
  turn?: SharedValue<number>;
}

/** How far `beat` has gone: 0 is home at rest, 1 the room at rest, whichever way the camera is heading. */
export function beatAt(beat: Beat, clock: number, heading: 1 | -1): number {
  "worklet";
  const [from, to, curve] = heading > 0 ? IN[beat] : OUT[beat];
  const t = eased(along(clock, from, to), curve);
  return heading > 0 ? t : 1 - t;
}

/** Whether a room's keys have come to where they are pressed. */
export function keysIn(clock: number, heading: 1 | -1): boolean {
  "worklet";
  return heading > 0 && clock >= Math.max(IN.action[1], IN.back[1]);
}

/** Whether the camera has left home, or has not come back to it yet. */
export function away(clock: number, heading: 1 | -1): boolean {
  "worklet";
  return heading > 0 ? clock > 0 : clock < CAMERA_MS.out;
}

/** How much of what home hands over to the room it flies into is still drawn by home itself: nothing else takes it, so there it goes with the rest. */
export function atHome({ clock, heading, to }: Flight): number {
  "worklet";
  if (to.get() !== "room") return 1 - beatAt("hush", clock.get(), heading.get());
  return away(clock.get(), heading.get()) ? 0 : 1;
}
