// The score pill's geometry (#1265): the Lantern Table mockup's `renderScore`, in its own px at
// its 874 × 402 frame. `unit` is how many of the app's points one of those px is.
//
// JSX-free, runtime imports relative — docs/agents/checks.md, "Node's TypeScript loader".

import { drawnShortEdge } from "../cardFaceModel.ts";
import { CHIP_H } from "../seatLayout.ts";
import type { TableFrame } from "../tableFrame.ts";
import { MOCKUP_STAGE_H, mockupPx } from "./noticeModel.ts";
import { SEATS_MAX } from "../../shared/seats.ts";

const REST_W = 124;
const OPEN_W = 236;
/** How far `roundOpen`'s back-out takes the panel past its width, as a share of its growth, and the air it keeps at that. */
const OPEN_OVERSHOOT = 0.1;
const OPEN_AIR = 6;
/** The open panel's foot, under its last row. */
const OPEN_FOOT = 6;
const OPEN_RADIUS = 12;
const BOARD_W = 440;
export const BOARD_H = 252;
const BOARD_RADIUS = 16;
const BOARD_DROP = 58.6;
const BOARD_ROW_SCALE = 1.2;

export const PILL_ROW = { x: 8, y: 26, step: 24, w: 220, h: 22 };
const BOARD_ROW = { x: 162, y: 46, step: 38 };
export const PILL_HEADER = { x: 12, y: 8, boardX: 164, boardY: 18, w: 212 };

export interface PillAnchor {
  /** The pill's right edge, which it opens leftward from. */
  right: number;
  top: number;
  restH: number;
  /** The felt's centre line, which the turn chip and the board are both centred on. */
  centreX: number;
  unit: number;
  /** The standings' rows, which the open panel is as tall as. */
  rows: number;
  /** The right seat, a pad out: its name's top, and its disc's left edge, which the name hangs inboard of. */
  seat: { top: number; left: number };
  /** The top seat's side: an open panel moving inboard of the right seat stops its left edge here. */
  clearOf: number;
}

/** The pill at rest in the chip row's right end, on the felt's centre line, sized for a full table's rows. */
export function pillAnchorFor(frame: TableFrame, windowWidth: number, scale: number, seat: PillAnchor["seat"], clearOf: number): PillAnchor {
  return {
    right: windowWidth - frame.tableRight - frame.pad,
    top: frame.tableTop,
    restH: CHIP_H(scale),
    centreX: (frame.tableLeft + windowWidth - frame.tableRight) / 2,
    unit: drawnShortEdge(scale) / MOCKUP_STAGE_H,
    rows: SEATS_MAX,
    seat,
    clearOf,
  };
}

// Ahead of every worklet that calls them: a worklet closes over them as it is declared.
function lerp(a: number, b: number, k: number): number {
  "worklet";
  return a + (b - a) * k;
}

function clamp01(v: number): number {
  "worklet";
  return Math.max(0, Math.min(1, v));
}

/** Where an open panel's left edge stops: clear of the top seat and of the turn chip, by what its opening overshoots. */
export function pillClearOf(pill: PillAnchor, turn: { left: number; w: number }): number {
  return Math.max(pill.clearOf, turn.left + turn.w + OPEN_OVERSHOOT * (OPEN_W - REST_W) * pill.unit + OPEN_AIR * pill.unit);
}

/**
 * How the open panel keeps off the right seat, the top seat and the turn chip: at full size where it
 * ends above the right seat; else moved inboard of it, as far as `clearOf` allows; else, still over
 * it, the whole panel drawn at `fit` of its size so it ends above it and short of `clearOf`.
 */
export function scorePillOpen(a: PillAnchor): { right: number; fit: number; h: number } {
  "worklet";
  const u = a.unit;
  const full = PILL_ROW.y + a.rows * PILL_ROW.step + OPEN_FOOT;
  const across = clamp01((a.right - a.clearOf) / (OPEN_W * u));
  if (a.top + full * u <= a.seat.top) return { right: a.right, fit: across, h: full * across };
  const right = Math.min(a.right, a.clearOf + OPEN_W * u);
  if (right <= a.seat.left) return { right, fit: 1, h: full };
  const fit = Math.min(across, clamp01((a.seat.top - a.top) / (full * u)));
  return { right: a.right, fit, h: full * fit };
}

/** G2: a vote's top edge, under the pill at rest. */
const VOTE_BELOW_PILL = 7;

export function voteTop(anchor: PillAnchor, scale: number): number {
  return anchor.top + anchor.restH + mockupPx(VOTE_BELOW_PILL, scale);
}

export interface PillBox {
  x: number;
  y: number;
  w: number;
  h: number;
  radius: number;
}

/** `open` may overshoot 1 on its back-out; `board` takes over from the open panel once past 0. */
export function scorePillBox(open: number, board: number, a: PillAnchor): PillBox {
  "worklet";
  const u = a.unit;
  const { right: openRight, h: openH, fit } = scorePillOpen(a);
  const openW = OPEN_W * fit;
  if (board > 0) {
    return {
      x: lerp(openRight - openW * u, a.centreX - (BOARD_W / 2) * u, board),
      y: lerp(a.top, a.top + BOARD_DROP * u, board),
      w: lerp(openW, BOARD_W, board) * u,
      h: lerp(openH, BOARD_H, board) * u,
      radius: lerp(OPEN_RADIUS, BOARD_RADIUS, board) * u,
    };
  }
  const w = lerp(REST_W, openW, open) * u;
  return {
    x: lerp(a.right, openRight, clamp01(open)) - w,
    y: a.top,
    w,
    h: lerp(a.restH, openH * u, open),
    radius: lerp(a.restH / 2, OPEN_RADIUS * u, clamp01(open)),
  };
}

/** What a press lands on: the drawn box, grown to `minTarget` tall around the pill at rest. */
export function scorePillHitBox(open: number, board: number, a: PillAnchor, minTarget: number): PillBox {
  "worklet";
  const box = scorePillBox(open, board, a);
  const restMid = a.top + a.restH / 2;
  const y = Math.min(box.y, restMid - minTarget / 2);
  return {
    x: box.x,
    y,
    w: Math.max(box.w, minTarget),
    h: Math.max(box.y + box.h, restMid + minTarget / 2) - y,
    radius: box.radius,
  };
}

export function scorePillFades(open: number, board: number): { chip: number; panel: number } {
  "worklet";
  if (board > 0) return { chip: 0, panel: 1 };
  return { chip: 1 - clamp01(open * 3), panel: clamp01((open - 0.3) / 0.5) };
}

/** The top-left corner and scale of the row at `pos`, best first, inside the box; `fit` is `scorePillOpen`'s. */
export function scorePillRow(pos: number, board: number, unit: number, fit = 1): { x: number; y: number; scale: number } {
  "worklet";
  return {
    x: lerp(PILL_ROW.x * fit, BOARD_ROW.x, board) * unit,
    y: lerp((PILL_ROW.y + pos * PILL_ROW.step) * fit, BOARD_ROW.y + pos * BOARD_ROW.step, board) * unit,
    scale: lerp(fit, BOARD_ROW_SCALE, board),
  };
}

export function scorePillHeader(board: number, unit: number, fit = 1): { x: number; y: number; scale: number } {
  "worklet";
  return {
    x: lerp(PILL_HEADER.x * fit, PILL_HEADER.boardX, board) * unit,
    y: lerp(PILL_HEADER.y * fit, PILL_HEADER.boardY, board) * unit,
    scale: lerp(fit, 1, board),
  };
}

export const PILL_SHADOW = { rest: { offsetY: 4, blur: 10 }, lifted: { offsetY: 18, blur: 36 }, spread: -8, alpha: 0.85 };

/** Where `scorePillTop` gives way to `scorePillFoot` down the plate. */
export const PILL_PLATE_STOPS = [0, 0.6, 1] as const;

/** How far the lifted shadow has faded in over the resting one. */
export function scorePillLift(open: number, board: number): number {
  "worklet";
  return Math.max(clamp01(open), board);
}
