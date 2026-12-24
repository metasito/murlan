// Where the two halves of playing with friends stand: a new table on one side, the code of another on the other.
//
// JSX-free, runtime imports relative — docs/agents/checks.md, "Node's TypeScript loader".
import type { Box } from "../homeCardField.ts";
import { TOUCH_TARGET_MIN } from "../../lib/tokens.ts";
import { BOARD, DRAWN, placesLayout, type PlacesLayout } from "./placesLayout.ts";
import type { Insets } from "./roomLayout.ts";

export interface HubLayout extends Pick<PlacesLayout, "k" | "back" | "title" | "landscape"> {
  create: { labelY: number; places: Box; track: Box };
  /** The button of the first half, and the room's own. */
  action: Box;
  /** What to do is said under the code until it is whole; then the two ways on stand there instead. */
  join: { x: number; w: number; labelY: number; code: Box; hint: Box; watch: Box; enter: Box };
  /** Where the room says what is happening, when something is. */
  notice: Box;
}

/** Watching is the lesser way on. */
const WATCH_W = 0.32;

export function hubLayout(window: { width: number; height: number }, insets: Insets): HubLayout {
  const { width: vw, height: vh } = window;
  const { k, back, title, top, landscape } = placesLayout(window, insets);
  const x = back.x;
  const span = vw - 2 * x;
  if (!landscape) {
    const from = Math.max(insets.top, 14 * k);
    const kv = (vh - from - Math.max(insets.bottom, 14 * k)) / 776;
    const at = (v: number) => from + v * kv;
    const box = (y: number, h: number): Box => ({ x, y: at(y), w: span, h: Math.max(TOUCH_TARGET_MIN, h * kv) });
    const small = span * WATCH_W;
    const apart = 12 * k;
    return {
      landscape, k, back, title,
      create: { labelY: at(76), places: { x, y: at(108), w: span, h: 112 * kv }, track: box(238, 58) },
      action: box(312, 60),
      notice: box(384, 48),
      join: { x, w: span, labelY: at(450), code: box(476, 84), hint: box(576, 60), watch: { ...box(576, 60), w: small }, enter: { ...box(576, 60), x: x + small + apart, w: span - small - apart } },
    };
  }
  const tall = vh >= BOARD.from;
  const u = tall ? Math.min(vw / BOARD.w, vh / BOARD.h) : Math.min(vh / DRAWN.short, k * 1.22);
  const at = (v: number) => (vh - (tall ? BOARD.h : DRAWN.short) * u) / 2 + v * u;
  const w = span * 0.468;
  const right = x + span - w;
  const [label, thing, row, foot] = tall
    ? [{ y: 172, h: 0 }, { y: 214, h: 190 }, { y: 446, h: 84 }, { y: 562, h: 84 }] as const
    : [{ y: 74, h: 0 }, { y: 104, h: 104 }, { y: 226, h: 52 }, { y: 296, h: 56 }] as const;
  const box = (left: number, { y, h }: { y: number; h: number }): Box => ({ x: left, y: at(y), w, h: Math.max(TOUCH_TARGET_MIN, h * u) });
  // The other half is one group, in the middle of the first half's height.
  const [said, code, keys] = tall ? [{ y: 278, h: 0 }, { y: 320, h: 124 }, { y: 472, h: 84 }] as const : [{ y: 122, h: 0 }, { y: 150, h: 70 }, { y: 238, h: 56 }] as const;
  const small = w * WATCH_W;
  const apart = 12 * u;
  return {
    landscape, k, back, title,
    create: { labelY: at(label.y), places: { x, y: at(thing.y), w, h: thing.h * u }, track: box(x, row) },
    action: box(x, foot),
    notice: top,
    join: {
      x: right, w, labelY: at(said.y),
      code: { x: right, y: at(code.y), w, h: code.h * u },
      hint: box(right, keys),
      watch: { ...box(right, keys), w: small },
      enter: { ...box(right + small + apart, keys), w: w - small - apart },
    },
  };
}
