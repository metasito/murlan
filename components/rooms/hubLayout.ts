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
  join: { x: number; w: number; labelY: number; code: Box; hint: Box; watch: Box; enter: Box };
  /** Where the room says what is happening, when something is. */
  notice: Box;
}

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
    const half = (span - 12 * k) / 2;
    return {
      landscape, k, back, title,
      create: { labelY: at(76), places: { x, y: at(108), w: span, h: 112 * kv }, track: box(238, 58) },
      action: box(312, 60),
      notice: box(384, 48),
      join: { x, w: span, labelY: at(450), code: box(476, 84), hint: { x, y: at(568), w: span, h: 36 * kv }, watch: { ...box(622, 60), w: half }, enter: { ...box(622, 60), x: x + span - half, w: half } },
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
  const code = tall ? 124 : 66;
  return {
    landscape, k, back, title,
    create: { labelY: at(label.y), places: { x, y: at(thing.y), w, h: thing.h * u }, track: box(x, row) },
    action: box(x, foot),
    notice: top,
    join: {
      x: right, w, labelY: at(label.y),
      code: { x: right, y: at(thing.y - 6), w, h: code * u },
      hint: { x: right, y: at(thing.y + code), w, h: 38 * u },
      watch: { ...box(right, row) },
      enter: box(right, foot),
    },
  };
}
