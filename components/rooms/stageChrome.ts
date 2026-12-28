// What every room and every page is drawn on, in each of the three windows: its margins, what each has at its
// head (the way back and the title), and the first and the last line of what is under that.
//
// JSX-free, runtime imports relative — docs/agents/checks.md, "Node's TypeScript loader".
import type { Box } from "../homeCardField.ts";
import { TOUCH_TARGET_MIN } from "../../lib/tokens.ts";
import { roomCloth } from "../parts/roomCloth.ts";

export interface Insets {
  top: number;
  bottom: number;
  left: number;
  right: number;
}

export interface Title {
  x: number;
  y: number;
  w: number;
  size: number;
}

export interface Chrome {
  /** `lying` is a phone; `board` a tablet or a laptop, which has the room to stand things over each other. */
  stage: "lying" | "board" | "upright";
  landscape: boolean;
  /** How large the design is drawn here: 1 on an 844 × 390 window, or 390 × 844 upright. */
  k: number;
  /** The same for heights. */
  kv: number;
  /** Where a height of the design stands. */
  at: (v: number) => number;
  x: number;
  span: number;
  back: Box;
  /** Beside the way back, to the far edge. */
  title: Title;
  /** Where what is under the head begins, and where the main key ends. */
  first: number;
  last: number;
}

/** The windows the design is drawn for, short side and long side. */
const DRAWN = { short: 390, long: 844 };
const BOARD = { w: 1180, h: 820, from: 600 };
const UPRIGHT_H = 776;
export const ROOM_TITLE_LEADING = 1.15;

/** No title is set smaller than this. */
const TITLE_LEAST = 22;

/** What the way back keeps clear of on the lowest windows. */
const UNDER_HEAD = 8;

/** Under the steps of the room, on a wide window where those come lower than the head does. */
const ON_CLOTH = 12;

/** The narrowest window that holds a room lying down, and the least height of one standing upright. */
const NARROWEST = 568;

/** The window a room is drawn for: one lying down that is too narrow for it has an upright room, taller than the window. */
export function roomWindow<W extends { width: number; height: number }>(window: W): { width: number; height: number } {
  const { width, height } = window;
  return width > height && width < NARROWEST ? { width, height: NARROWEST } : { width, height };
}

/** What a window keeps free at either side. */
export function sides(landscape: boolean, k: number, { left, right }: Insets): number {
  return Math.max(landscape ? Math.max(TOUCH_TARGET_MIN, 46 * k) : Math.max(16, 22 * k), left, right);
}

export function stageChrome({ width: vw, height: vh }: { width: number; height: number }, insets: Insets): Chrome {
  const chrome = (stage: Chrome["stage"], k: number, kv: number, from: number, x: number, head: { y: number; back: number; gap: number; size: number; first: number; last: number }): Chrome => {
    const at = (v: number) => from + v * kv;
    const span = vw - 2 * x;
    const back = Math.max(TOUCH_TARGET_MIN, head.back);
    const title = back + head.gap;
    return {
      stage,
      landscape: stage !== "upright",
      k,
      kv,
      at,
      x,
      span,
      back: { x, y: at(head.y), w: back, h: back },
      title: { x: x + title, y: at(head.y) + (back - head.size * ROOM_TITLE_LEADING) / 2, w: span - title, size: head.size },
      first: Math.max(at(head.first), at(head.y) + back + UNDER_HEAD),
      last: at(head.last),
    };
  };
  if (vw <= vh) {
    const k = Math.min(vw / DRAWN.short, vh / DRAWN.long);
    const top = Math.max(insets.top, 14 * k);
    const kv = (vh - top - Math.max(insets.bottom, 14 * k)) / UPRIGHT_H;
    return chrome("upright", k, kv, top, sides(false, k, insets), { y: 6, back: 44 * k, gap: 14 * k, size: Math.max(TITLE_LEAST, 28 * k), first: 56, last: 770 });
  }
  if (vh < BOARD.from) {
    const k = Math.min(vw / DRAWN.long, vh / DRAWN.short);
    const kv = Math.min(vh / DRAWN.short, k * 1.22);
    return chrome("lying", k, kv, (vh - DRAWN.short * kv) / 2, sides(true, k, insets), { y: 16, back: 44 * k, gap: 14 * k, size: Math.max(TITLE_LEAST, 28 * k), first: 76, last: 364 });
  }
  const u = Math.min(vw / BOARD.w, vh / BOARD.h);
  const x = Math.max(insets.left, insets.right, 64 * u, (vw - 1052 * u) / 2);
  const from = (vh - BOARD.h * u) / 2;
  const cloth = roomCloth({ width: vw, height: vh }).y + ON_CLOTH * u;
  return chrome("board", 1.4 * u, u, from, x, { y: 30, back: 62 * u, gap: 20 * u, size: 39 * u, first: Math.max(106, (cloth - from) / u), last: 764 });
}
