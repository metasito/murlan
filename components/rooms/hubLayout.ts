// Where the two halves of playing with friends stand: a new table on one side, the code of another on the other.
//
// JSX-free, runtime imports relative — docs/agents/checks.md, "Node's TypeScript loader".
import type { Box } from "../homeCardField.ts";
import { TOUCH_TARGET_MIN } from "../../lib/tokens.ts";
import { placesLayout, type PlacesLayout } from "./placesLayout.ts";
import { stageChrome, type Insets } from "./stageChrome.ts";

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
  const { stage, k, kv, at, x, span } = stageChrome(window, insets);
  const { back, title, top, landscape } = placesLayout(window, insets);
  if (!landscape) {
    const box = (y: number, h: number): Box => ({ x, y: at(y), w: span, h: Math.max(TOUCH_TARGET_MIN, h * kv) });
    const small = span * WATCH_W;
    const apart = 12 * k;
    return {
      landscape, k, back, title,
      create: { labelY: at(76), places: { x, y: at(108), w: span, h: 112 * kv }, track: box(238, 58) },
      action: box(312, 60),
      notice: box(384, 48),
      join: { x, w: span, labelY: at(450), code: box(480, 104), hint: box(598, 40), watch: { ...box(652, 60), w: small }, enter: { ...box(652, 60), x: x + small + apart, w: span - small - apart } },
    };
  }
  const tall = stage === "board";
  const w = span * 0.468;
  const right = x + span - w;
  const [label, thing, row, foot] = tall
    ? [{ y: 166, h: 0 }, { y: 214, h: 190 }, { y: 446, h: 84 }, { y: 562, h: 84 }] as const
    : [{ y: 72, h: 0 }, { y: 104, h: 104 }, { y: 226, h: 52 }, { y: 296, h: 56 }] as const;
  const box = (left: number, { y, h }: { y: number; h: number }): Box => ({ x: left, y: at(y), w, h: Math.max(TOUCH_TARGET_MIN, h * kv) });
  // Line for line beside the first half: its code where the places are, its keys where the button is.
  const small = w * WATCH_W;
  const apart = 12 * kv;
  return {
    landscape, k, back, title,
    create: { labelY: at(label.y), places: { x, y: at(thing.y), w, h: thing.h * kv }, track: box(x, row) },
    action: box(x, foot),
    notice: top,
    join: {
      x: right, w, labelY: at(label.y),
      code: { x: right, y: at(thing.y), w, h: thing.h * kv },
      hint: box(right, row),
      watch: { ...box(right, foot), w: small },
      enter: { ...box(right + small + apart, foot), w: w - small - apart },
    },
  };
}
