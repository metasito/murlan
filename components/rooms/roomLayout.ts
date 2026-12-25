// Where everything stands inside a way to play's card: the way back and the title, three tracks,
// the players side by side, and the one button.
// On a tablet or a laptop the players stand across the whole room, over the tracks.
//
// JSX-free, runtime imports relative — docs/agents/checks.md, "Node's TypeScript loader".
import type { Box } from "../homeCardField.ts";
import { TOUCH_TARGET_MIN } from "../../lib/tokens.ts";
import { underFrame } from "../parts/underFrame.ts";
import { stageChrome, type Chrome, type Insets, type Title } from "./stageChrome.ts";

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
  title: Title;
  rows: readonly [TrackRow, TrackRow, TrackRow];
  seats: SeatsBox;
  action: Box;
}

/** The most players a room seats. */
export const SEATS = 4;
const CARD_TALL = 1.4;
/** A label and what keeps it off the thing under it. */
const LABEL_H = 19;

const gapOf = (span: number, w: number) => (span - w * SEATS) / (SEATS - 1);

function lying({ landscape, k, kv, at, x: safe, span: all, back, title }: Chrome): RoomLayout {
  const left = all * 0.468;
  const x = safe + left + 26 * k;
  const span = safe + all - x;
  const w = Math.min((span - 24 * k) / SEATS, 97 * k, (118 * kv) / CARD_TALL);
  const keyH = Math.max(28, 28 * k);
  const keyY = 186 * kv - keyH;
  const nameSize = underFrame(0, 0, k).nameSize;
  const over = (label: number, top: number) => Math.min(at(label), at(top) - LABEL_H * Math.max(1, k));
  const row = (label: number, top: number, h: number): TrackRow => ({ labelY: over(label, top), track: { x: safe, y: at(top), w: left, h: Math.max(TOUCH_TARGET_MIN, h * kv) } });
  return {
    landscape,
    k,
    back,
    title,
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

function board({ landscape, k, kv: u, at, x, span, back, title }: Chrome): RoomLayout {
  const w = 216 * u;
  const between = 26 * u;
  const row = (from: number, share: number): TrackRow => ({
    labelY: at(560),
    track: { x: x + from * (span + between), y: at(588), w: share * (span + between) - between, h: 104 * u },
  });
  return {
    landscape,
    k,
    back,
    title,
    rows: [row(0, 0.41), row(0.41, 0.37), row(0.78, 0.22)],
    seats: { labelY: at(118), x, y: at(148), span, w, gap: gapOf(span, w), nameY: w * CARD_TALL + 14 * u, nameSize: underFrame(0, 0, k).nameSize, keyY: w * CARD_TALL + 52 * u, keyH: 42 * u },
    action: { x: x + span * 0.22, y: at(716), w: span * 0.56, h: 74 * u },
  };
}

function upright({ landscape, k, kv, at, x: safe, span, back, title }: Chrome): RoomLayout {
  const w = Math.min((span - 24 * k) / SEATS, (112 * kv) / CARD_TALL);
  const keyH = Math.max(28, 30 * k);
  const nameSize = underFrame(0, 0, k).nameSize;
  const nameY = w * CARD_TALL + 8 * kv;
  const row = (label: number, y: number, h: number): TrackRow => ({ labelY: at(label), track: { x: safe, y: at(y), w: span, h: Math.max(TOUCH_TARGET_MIN, h * kv) } });
  return {
    landscape,
    k,
    back,
    title,
    rows: [row(320, 342, 84), row(454, 476, 58), row(562, 584, 58)],
    seats: { labelY: at(86), x: safe, y: at(110), span, w, gap: gapOf(span, w), nameY, nameSize, keyY: nameY + nameSize * 1.1 + 8 * kv, keyH },
    action: { x: safe, y: at(692), w: span, h: Math.max(48, 60 * kv) },
  };
}

const STAGES = { lying, board, upright };

export function roomLayout(window: { width: number; height: number }, insets: Insets): RoomLayout {
  const chrome = stageChrome(window, insets);
  return STAGES[chrome.stage](chrome);
}

/** The middle of place `slot`; `split` leaves a wider gap between the first two and the last two. */
export function seatX({ x, w, gap }: SeatsBox, slot: number, split: boolean): number {
  const near = split ? gap * 0.5 : gap;
  return x + w / 2 + slot * (w + near) + (split && slot > 1 ? gap * 1.5 : 0);
}
