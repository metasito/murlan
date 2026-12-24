// Where everything stands inside a way to play's card: the way back and the title, three tracks,
// the players side by side, and the one button.
// On a tablet or a laptop the players stand across the whole room, over the tracks.
//
// JSX-free, runtime imports relative — docs/agents/checks.md, "Node's TypeScript loader".
import type { Box } from "../homeCardField.ts";
import { TOUCH_TARGET_MIN } from "../../lib/tokens.ts";

export interface Insets {
  top: number;
  bottom: number;
  left: number;
  right: number;
}

export interface TrackRow {
  labelY: number;
  track: Box;
}

export interface SeatsBox {
  labelY: number;
  x: number;
  /** The portraits' upper edge. */
  y: number;
  span: number;
  /** One portrait's width. */
  w: number;
  gap: number;
  /** Below the portraits' upper edge: where a name stands, and the key under it. */
  nameY: number;
  nameSize: number;
  keyY: number;
  keyH: number;
}

export interface RoomLayout {
  landscape: boolean;
  /** How large the design is drawn here: 1 on an 844 × 390 window, or 390 × 844 upright. */
  k: number;
  back: Box;
  title: { x: number; y: number; w: number; size: number };
  rows: readonly [TrackRow, TrackRow, TrackRow];
  seats: SeatsBox;
  action: Box;
}

/** The windows the design is drawn for, short side and long side. */
const DRAWN = { short: 390, long: 844 };
/** From this height on a window that lies down has the players across all of it, over the three tracks: a tablet, a laptop. */
const BOARD = { w: 1180, h: 820, from: 600 };
/** The most players a room seats. */
export const SEATS = 4;
const CARD_TALL = 1.4;
/** A label and what keeps it off the thing under it. */
const LABEL_H = 19;
export const ROOM_TITLE_LEADING = 1.15;

const gapOf = (span: number, w: number) => (span - w * SEATS) / (SEATS - 1);

function lying(vw: number, vh: number, insets: Insets): RoomLayout {
  const k = Math.min(vw / DRAWN.long, vh / DRAWN.short);
  const kv = Math.min(vh / DRAWN.short, k * 1.22);
  const at = (v: number) => (vh - DRAWN.short * kv) / 2 + v * kv;
  const safe = Math.max(TOUCH_TARGET_MIN, 46 * k, insets.left, insets.right);
  const back = Math.max(TOUCH_TARGET_MIN, 44 * k);
  const title = 28 * k;
  const left = (vw - 2 * safe) * 0.468;
  const x = safe + left + 26 * k;
  const span = vw - safe - x;
  const w = Math.min((span - 24 * k) / SEATS, 97 * k, (118 * kv) / CARD_TALL);
  const keyH = Math.max(28, 28 * k);
  const keyY = 186 * kv - keyH;
  const nameSize = Math.max(16, 17 * k);
  const over = (label: number, top: number) => Math.min(at(label), at(top) - LABEL_H * Math.max(1, k));
  const row = (label: number, top: number, h: number): TrackRow => ({ labelY: over(label, top), track: { x: safe, y: at(top), w: left, h: Math.max(TOUCH_TARGET_MIN, h * kv) } });
  return {
    landscape: true,
    k,
    back: { x: safe, y: at(18), w: back, h: back },
    title: { x: safe + back + 14 * k, y: at(18) + (back - title * ROOM_TITLE_LEADING) / 2, w: vw - 2 * safe - back - 14 * k, size: title },
    rows: [row(78, 98, 78), row(192, 212, 52), row(280, 300, 52)],
    seats: {
      labelY: over(78, 98),
      x,
      y: at(99),
      span,
      w,
      gap: gapOf(span, w),
      nameY: w * CARD_TALL + (keyY - w * CARD_TALL - nameSize * 1.1) / 2 + kv,
      nameSize,
      keyY,
      keyH,
    },
    action: { x, y: at(296), w: span, h: Math.max(48, 52 * kv + 4 * k) },
  };
}

function board(vw: number, vh: number, insets: Insets): RoomLayout {
  const u = Math.min(vw / BOARD.w, vh / BOARD.h);
  const k = 1.4 * u;
  const at = (v: number) => (vh - BOARD.h * u) / 2 + v * u;
  const span = Math.min(vw - 2 * Math.max(insets.left, insets.right, 56 * u), 1068 * u);
  const x = (vw - span) / 2;
  const back = Math.max(TOUCH_TARGET_MIN, 62 * u);
  const title = 40 * u;
  const w = 216 * u;
  const between = 26 * u;
  const row = (from: number, share: number): TrackRow => ({
    labelY: at(560),
    track: { x: x + from * (span + between), y: at(588), w: share * (span + between) - between, h: 104 * u },
  });
  return {
    landscape: true,
    k,
    back: { x, y: at(34), w: back, h: back },
    title: { x: x + back + 20 * u, y: at(34) + (back - title * ROOM_TITLE_LEADING) / 2, w: span - back - 20 * u, size: title },
    rows: [row(0, 0.41), row(0.41, 0.37), row(0.78, 0.22)],
    seats: { labelY: at(118), x, y: at(148), span, w, gap: gapOf(span, w), nameY: w * CARD_TALL + 14 * u, nameSize: 25 * u, keyY: w * CARD_TALL + 52 * u, keyH: 42 * u },
    action: { x: x + span * 0.22, y: at(716), w: span * 0.56, h: 74 * u },
  };
}

function upright(vw: number, vh: number, insets: Insets): RoomLayout {
  const k = Math.min(vw / DRAWN.short, vh / DRAWN.long);
  const top = Math.max(insets.top, 14 * k);
  const kv = (vh - top - Math.max(insets.bottom, 14 * k)) / 776;
  const at = (v: number) => top + v * kv;
  const safe = Math.max(16, 22 * k, insets.left, insets.right);
  const back = Math.max(TOUCH_TARGET_MIN, 44 * k);
  const title = 26 * k;
  const span = vw - 2 * safe;
  const w = Math.min((span - 24 * k) / SEATS, (112 * kv) / CARD_TALL);
  const keyH = Math.max(28, 30 * k);
  const nameSize = Math.max(14, 16 * k);
  const nameY = w * CARD_TALL + 8 * kv;
  const row = (label: number, y: number, h: number): TrackRow => ({ labelY: at(label), track: { x: safe, y: at(y), w: span, h: Math.max(TOUCH_TARGET_MIN, h * kv) } });
  return {
    landscape: false,
    k,
    back: { x: safe, y: at(6), w: back, h: back },
    title: { x: safe + back + 12 * k, y: at(6) + (back - title * ROOM_TITLE_LEADING) / 2, w: span - back - 12 * k, size: title },
    rows: [row(320, 342, 84), row(454, 476, 58), row(562, 584, 58)],
    seats: { labelY: at(86), x: safe, y: at(110), span, w, gap: gapOf(span, w), nameY, nameSize, keyY: nameY + nameSize * 1.1 + 8 * kv, keyH },
    action: { x: safe, y: at(692), w: span, h: Math.max(48, 60 * kv) },
  };
}

export function roomLayout({ width, height }: { width: number; height: number }, insets: Insets): RoomLayout {
  if (width <= height) return upright(width, height, insets);
  return (height < BOARD.from ? lying : board)(width, height, insets);
}

/** The middle of place `slot`; `split` leaves a wider gap between the first two and the last two. */
export function seatX({ x, w, gap }: SeatsBox, slot: number, split: boolean): number {
  const near = split ? gap * 0.5 : gap;
  return x + w / 2 + slot * (w + near) + (split && slot > 1 ? gap * 1.5 : 0);
}
