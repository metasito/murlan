// Where the end of a match stands in its room, in points of the furniture.
//
// JSX-free, runtime imports relative — docs/agents/checks.md, "Node's TypeScript loader".
import type { Rect } from "../tableLayout.ts";
import { SEATS_MAX } from "../../shared/seats.ts";

export const BOARD = {
  /** The winner's frame, as tall as the board, and the narrower ones two winners or more stand in side by side. */
  frame: [200, 104, 62, 45],
  /** The widest a frame stands over a note on the viewer's rating, over the winner's name, and over both. */
  frameOver: { note: 150, name: 174, both: 120 },
  /** The winner's frame with the viewer's own beside it, and that one. */
  beside: { winner: 126, own: 64 },
  /** The gold medal on the frame's foot, in frame widths, and how much of it hangs under. */
  medal: { w: 0.32, hangs: 0.1 },
  /** The name under a winner's frame where the viewer is not the winner. */
  name: { over: 8, h: 20, text: 16 },
  framesApart: 14,
  /** The frame's own height over its width. */
  frameTall: 1.4,
  column: 204,
  plate: { below: 10, padY: 5, padX: 8, radius: 10 },
  note: { text: 14, lead: 1.25 },
  /** What the match did to the viewer's rating, at the right end of the headline: the change, and under it what it came to. */
  rating: { w: 76, change: 28, value: 22, between: 4, lead: 1.15 },
  /** Between the winner and the list, and how wide the list and its keys are: the most, and the least on a narrow cloth. */
  apart: { most: 26, least: 18 },
  right: { most: 360, least: 297 },
  title: { h: 44, text: 36 },
  /** A win's moulded words, which stand up out of the title's line. */
  won: { h: 60, over: 4 },
  sub: { h: 24, text: 19, under: 8 },
  list: { pad: 4, row: 36, rowRadius: 10, padX: 12, between: 10, place: 14, figure: 24, text: 16, total: 18, gain: 15, totalW: 24 },
  /** `on`: how wide the way on is, for one of the way home. */
  keys: { on: 1.8, h: 58, over: 10, between: 12, text: 18, padX: 16, mark: 6 },
  stops: 15,
} as const;

/** Kept free under the board for what the players say, in points of the furniture but never less than their smallest type at the largest text; and round it to the window's edges. */
const WORDS_H = { at: 34, least: 39 };
const AIR = 10;
/** And to the edge of the room's cloth. */
const CLEAR = 12;

export interface MatchBoardPlace {
  /** The whole board, and how many points one of its own is. */
  box: Rect;
  unit: number;
  /** In points of the board: `BOARD.apart` and `BOARD.right`, as wide as this window leaves them. */
  apart: number;
  right: number;
}

const rightTall = (rows: number) => BOARD.title.h + BOARD.sub.h + BOARD.sub.under + rows * BOARD.list.row + 2 * BOARD.list.pad + BOARD.keys.over + BOARD.keys.h;

/** `key` is the menu key, which the winner's frame stands clear of; nothing stands past the sides or the foot of the room's `cloth`. Sized for a full table's rows whatever `rows` there are, so a match of two and one of four stand in one place. */
export function matchBoardPlace(safe: Rect, key: Rect, furniture: number, cloth: Rect): MatchBoardPlace {
  const h = rightTall(SEATS_MAX);
  const from = Math.max(key.x + key.w + AIR, cloth.x + CLEAR);
  const to = Math.min(safe.x + safe.w - AIR, cloth.x + cloth.w - CLEAR);
  const words = Math.max(WORDS_H.at * furniture, WORDS_H.least);
  const unit = Math.min(furniture, (to - from) / (BOARD.column + BOARD.apart.least + BOARD.right.least), (safe.h - words - AIR) / h);
  const free = safe.h - words - h * unit;
  const beside = (to - from) / unit - BOARD.column;
  const apart = Math.min(BOARD.apart.most, Math.max(BOARD.apart.least, beside - BOARD.right.most));
  const right = Math.min(BOARD.right.most, beside - apart);
  const w = (BOARD.column + apart + right) * unit;
  const y = Math.min(safe.y + free / 2, cloth.y + cloth.h - AIR - h * unit);
  return { unit, apart, right, box: { x: from + (to - from - w) / 2, y: Math.max(safe.y + AIR / 2, y), w, h: h * unit } };
}

/** Which of the standings' rows is dealt when: from the last place up, and the viewer's own after everybody's. */
export function dealtAt(rows: readonly { mine: boolean }[]): number[] {
  const own = rows.findIndex((row) => row.mine);
  return rows.map((_, at) => (at === own ? rows.length - 1 : rows.length - 1 - at - (own > at ? 1 : 0)));
}

/** How wide each of `winners` frames stands, in points of the board; `beside` one of them stands the viewer's own. */
export function winnerFrame(winners: number, noted: boolean, named: boolean, beside = false): number {
  const w = Math.min(beside ? BOARD.beside.winner : Infinity, BOARD.frame[Math.min(Math.max(winners, 1), BOARD.frame.length) - 1]);
  const { both, name, note } = BOARD.frameOver;
  return Math.min(w, named ? (noted ? both : name) : noted ? note : w);
}
