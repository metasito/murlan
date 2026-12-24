// The one camera: how long it takes to go into a card or back out of it, and when each thing on
// either side of the glass moves while it does.
//
// JSX-free, runtime imports relative — docs/agents/checks.md, "Node's TypeScript loader".
import type { SharedValue } from "react-native-reanimated";
import { eased, type Curve } from "../../lib/timeline/easing.ts";

/** The way in and the way out, how long the front card first draws back, and long enough for what has just been put up to be drawn. */
export const CAMERA_MS = { in: 640, out: 520, pull: 130, drawn: 17 } as const;

type Span = readonly [from: number, to: number, curve: Curve];

/** What moves, and when, in the milliseconds of the way in and of the way out. */
const IN = {
  dolly: [60, 520, "inOutSoft"],
  home: [0, 280, "in"],
  others: [40, 400, "in"],
  room: [300, 480, "linear"],
  title: [40, 500, "inOut"],
  action: [60, 560, "inOut"],
  seat0: [90, 560, "inOut"],
  seat1: [110, 540, "inOutSoft"],
  seat2: [150, 600, "inOutSoft"],
  seat3: [180, 640, "inOutSoft"],
  frames: [170, 400, "inOutSoft"],
  words: [380, 560, "out"],
  row0: [300, 580, "back"],
  row1: [335, 610, "back"],
  row2: [370, 640, "back"],
  back: [320, 580, "back"],
} as const satisfies Record<string, Span>;

export type Beat = keyof typeof IN;

const OUT: Record<Beat, Span> = {
  dolly: [40, 380, "out"],
  home: [190, 480, "outLong"],
  others: [150, 470, "outLong"],
  room: [30, 170, "linear"],
  title: [0, 360, "inOut"],
  action: [0, 380, "inOut"],
  seat0: [0, 400, "inOut"],
  seat1: [30, 380, "out"],
  seat2: [0, 300, "out"],
  seat3: [0, 270, "out"],
  frames: [20, 200, "inOutSoft"],
  words: [0, 90, "linear"],
  row0: [40, 200, "inOutSoft"],
  row1: [20, 180, "inOutSoft"],
  row2: [0, 160, "inOutSoft"],
  back: [0, 170, "inOutSoft"],
};

/** One flight. `heading` is 1 on the way into the room and -1 on the way out; `clock` is the milliseconds gone. */
export interface Flight {
  clock: SharedValue<number>;
  heading: SharedValue<1 | -1>;
}

/** How far `beat` has gone: 0 is home at rest, 1 the room at rest, whichever way the camera is heading. */
export function beatAt(beat: Beat, clock: number, heading: 1 | -1): number {
  "worklet";
  const [from, to, curve] = heading > 0 ? IN[beat] : OUT[beat];
  const t = eased(Math.min(1, Math.max(0, (clock - from) / (to - from))), curve);
  return heading > 0 ? t : 1 - t;
}

/** Whether the camera has left home, or has not come back to it yet. */
export function away(clock: number, heading: 1 | -1): boolean {
  "worklet";
  return heading > 0 ? clock > 0 : clock < CAMERA_MS.out;
}
