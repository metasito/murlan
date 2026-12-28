// Where the end of a match stands in its room, in points of the furniture: the round's row of players, whoever
// won it larger, beside what is said of it over the ways on.
//
// JSX-free, runtime imports relative — docs/agents/checks.md, "Node's TypeScript loader".
import { fitSize, KEY_LETTER, twoLineStep } from "../nameFit.ts";
import type { Rect } from "../tableLayout.ts";
import { layRow, PODIUM, rowTall, rowWide, type PodiumPlace, type RowGroup } from "./roundPodiumModel.ts";

export const BOARD = {
  /** How much larger than the others a winner stands, which a round's never does. */
  lead: 1.6,
  /** The most a point of the row is, for one of the board's. */
  rowMost: 1.3,
  /** Between the row and what is beside it: the title, what the viewer's rating came to, what is said of the match, and the ways on. */
  apart: 26,
  side: { w: 200, between: 8 },
  /** Its words, on two lines before they would be set smaller than `least` on one. */
  title: { h: 54, text: 40, least: 22 },
  note: { text: 14, lead: 1.25, padY: 5, padX: 8, radius: 10 },
  sub: { text: 17, lead: 1.2 },
  /** What the match did to the viewer's rating: the change, and beside it what it came to. */
  rating: { change: 28, value: 22, between: 4, apart: 12, lead: 1.15 },
  keys: { h: 54, between: 10, text: 18, padX: 16, mark: 6 },
  stops: 15,
} as const;

/** Kept free round the board to the window's edges, and to the ends of the room's cloth and its other two edges. */
const AIR = 10;
const CLEAR = { ends: 12, edge: 11 };
/** The board in its own points, at a full table's row: what its unit is sized for. */
const FULL = { w: 700, h: 300 };
const FULL_ROW: readonly RowGroup[] = [{ frames: [PODIUM.frame * BOARD.lead], leads: true }, ...Array.from({ length: 3 }, () => ({ frames: [PODIUM.frame], leads: false }))];

export interface MatchBoardPlace {
  /** The whole board, and how many points one of its own is. */
  box: Rect;
  unit: number;
}

/** In the middle of the room's `cloth`; `key` is the menu key, which it stands under or beside. */
export function matchBoardPlace(safe: Rect, key: Rect, furniture: number, cloth: Rect): MatchBoardPlace {
  const top = Math.max(safe.y, cloth.y + CLEAR.edge);
  const foot = Math.min(safe.y + safe.h, cloth.y + cloth.h - CLEAR.edge);
  const from = Math.max(safe.x, cloth.x + CLEAR.ends, top < key.y + key.h ? key.x + key.w + AIR : 0);
  const to = Math.min(safe.x + safe.w - AIR, cloth.x + cloth.w - CLEAR.ends);
  const unit = Math.min(furniture, (to - from) / FULL.w, (foot - top) / FULL.h);
  const w = Math.min(to - from, (rowWide(FULL_ROW) * BOARD.rowMost + PODIUM.plate.wide + BOARD.apart + BOARD.side.w) * unit);
  const h = Math.min(foot - top, rowTall(FULL_ROW) * BOARD.rowMost * unit);
  return { unit, box: { x: (from + to - w) / 2, y: (top + foot - h) / 2, w, h } };
}

/** How the title is set in the width beside the row. */
export function titleSet(words: string, u: number): { size: number; lines: 1 | 2 } {
  const { title, side } = BOARD;
  const size = fitSize(words.length, side.w * u, { letter: KEY_LETTER, least: 0, full: title.text * u });
  if (size >= title.least * u || !words.includes(" ")) return { size, lines: 1 };
  return { size: Math.max(size, twoLineStep(words, side.w * u, title.least * u)), lines: 2 };
}

export interface MatchStands extends Pick<PodiumPlace, "stands" | "plates" | "unit"> {
  /** The words, over the ways on. */
  side: Rect;
}

/** The board of these players: `groups` how many stand together, and whether they won. */
export function matchStands({ box, unit }: MatchBoardPlace, groups: readonly { players: number; won: boolean }[]): MatchStands {
  const row = groups.map(({ players, won }): RowGroup => ({ frames: Array.from({ length: players }, () => PODIUM.frame * (won ? BOARD.lead : 1)), leads: won }));
  const more = PODIUM.plate.wide;
  const beside = (BOARD.apart + BOARD.side.w) * unit;
  const u = Math.min(BOARD.rowMost * unit, (box.w - beside) / (rowWide(row) + more), box.h / rowTall(row));
  const [wide, tall] = [(rowWide(row) + more) * u, rowTall(row) * u];
  const x = box.x + (box.w - wide - beside) / 2;
  const y = box.y + (box.h - tall) / 2;
  const h = Math.max(tall, Math.min(box.h, FULL.h * unit));
  return {
    unit: u,
    ...layRow(row, u, x + (more / 2) * u, y),
    side: { x: x + wide + BOARD.apart * unit, y: box.y + (box.h - h) / 2, w: BOARD.side.w * unit, h },
  };
}
