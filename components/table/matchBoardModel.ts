// Where the end of a match stands in its room, in points of the furniture.
//
// JSX-free, runtime imports relative — docs/agents/checks.md, "Node's TypeScript loader".
import type { Rect } from "../tableLayout.ts";
import { SEATS_MAX } from "../../shared/seats.ts";

export const BOARD = {
  /** The winner's frame, and the narrower ones two winners or more stand in side by side. */
  frame: [128, 104, 84, 72],
  framesApart: 14,
  /** The frame's own height over its width. */
  frameTall: 1.4,
  column: 190,
  plate: { below: 8, padY: 5, padX: 8, radius: 10 },
  name: { h: 26, text: 17, total: 15, chipPadX: 7, chipRadius: 6 },
  rating: { text: 13, value: 17, between: 6, lead: 1.25 },
  apart: 26,
  right: 360,
  title: { h: 44, text: 36 },
  /** A win's moulded words, which stand up out of the title's line. */
  won: { h: 60, over: 4 },
  sub: { h: 24, text: 19, under: 8 },
  list: { pad: 5, row: 36, rowRadius: 10, padX: 12, between: 10, place: 14, figure: 24, text: 16, total: 18 },
  keys: { h: 44, over: 12, between: 12, text: 17, padX: 16, mark: 6 },
  stops: 15,
} as const;

/** Kept free under the board for what the players say, and round it to the window's edges. */
const WORDS_H = 34;
const AIR = 10;

export interface MatchBoardPlace {
  /** The whole board, and how many points one of its own is. */
  box: Rect;
  unit: number;
}

const rightTall = (rows: number) => BOARD.title.h + BOARD.sub.h + BOARD.sub.under + rows * BOARD.list.row + 2 * BOARD.list.pad + BOARD.keys.over + BOARD.keys.h;

/** Sized for a full table's rows whatever `rows` there are, so a match of two and one of four stand in one place. */
export function matchBoardPlace(safe: Rect, furniture: number): MatchBoardPlace {
  const w = BOARD.column + BOARD.apart + BOARD.right;
  const h = rightTall(SEATS_MAX);
  const unit = Math.min(furniture, (safe.w - 2 * AIR) / w, (safe.h - WORDS_H * furniture - AIR) / h);
  const free = safe.h - WORDS_H * furniture - h * unit;
  return { unit, box: { x: safe.x + (safe.w - w * unit) / 2, y: safe.y + Math.max(AIR / 2, free / 2), w: w * unit, h: h * unit } };
}
