// Where the end of a match stands in its room, in points of the furniture: the round's row of players, whoever
// won it larger, beside what is said of it over the ways on.
//
// JSX-free, runtime imports relative — docs/agents/checks.md, "Node's TypeScript loader".
import { fitSize, KEY_LETTER, longestWord, twoLineStep } from "../nameFit.ts";
import type { Rect } from "../tableLayout.ts";
import { layRow, nameSet, PODIUM, rowTall, rowWide, type NameSet, type PodiumPlace, type RowGroup } from "./roundPodiumModel.ts";

export const BOARD = {
  /** How much larger than the others a winner stands, which a round's never does. */
  lead: 1.6,
  /** The most a point of the row is, for one of the board's. */
  rowMost: 1.3,
  /** Between the row and what is beside it: the title, what the viewer's rating came to, what is said of the match, and the ways on. */
  apart: 26,
  side: { w: 200, between: 8 },
  /** Its words, on two lines before they would be set smaller than `least` on one, and never under `read`; a word all in capitals takes `capital` of its size a letter. */
  title: { h: 54, text: 40, least: 22, read: 12, capital: 0.7 },
  note: { text: 14, lead: 1.25, padY: 5, padX: 8, radius: 10 },
  sub: { text: 17, lead: 1.2 },
  /** What the match did to the viewer's rating: the change, and beside it what it came to. */
  rating: { change: 28, value: 22, between: 4, apart: 12, lead: 1.15 },
  keys: { h: 54, between: 10, text: 18, note: 13, padX: 16, mark: 6 },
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

/** How the title is set in the width beside the row; null where a name in it is too long to be whole there. */
export function titleSet(words: string, u: number): { size: number; lines: 1 | 2 } | null {
  const { title, side } = BOARD;
  const room = side.w * u;
  const one = fitSize(words.length, room, { letter: KEY_LETTER, least: 0, full: title.text * u });
  if (one >= title.least * u) return { size: one, lines: 1 };
  const size = Math.min(twoLineStep(words, room, title.least * u), room / (longestWord(words) * title.capital));
  return size < title.read ? null : { size, lines: 2 };
}

export interface MatchGroup {
  players: number;
  won: boolean;
  names?: readonly string[];
}

export interface MatchStands extends Pick<PodiumPlace, "stands" | "plates" | "unit"> {
  names: NameSet[];
  /** The words, over the ways on. */
  side: Rect;
}

/** The board of these players: `groups` how many stand together, and whether they won. */
export function matchStands({ box, unit }: MatchBoardPlace, groups: readonly MatchGroup[]): MatchStands {
  const row = groups.map(({ players, won }): RowGroup => ({ frames: Array.from({ length: players }, () => PODIUM.frame * (won ? BOARD.lead : 1)), leads: won }));
  const more = PODIUM.plate.wide;
  const beside = (BOARD.apart + BOARD.side.w) * unit;
  const wide = rowWide(row) + more;
  const setIn = (room: number) => {
    const u = Math.min(BOARD.rowMost * unit, (box.w - beside) / wide, box.h / rowTall(row, room));
    const x = box.x + (box.w - wide * u - beside) / 2;
    const laid = layRow(row, u, x + (more / 2) * u, box.y + (box.h - rowTall(row, room) * u) / 2, room);
    const names = groups.map(({ names: of = [] }, i) => nameSet(of, laid.plates[i].w, u, of.length > 1));
    const need = Math.max(...names.map(({ tall }) => tall)) / u;
    return { ...laid, unit: u, x, names, need };
  };
  let room: number = PODIUM.plate.name;
  let set = setIn(room);
  // Taller names make the row smaller, and a smaller row may break one more name.
  while (set.need > room + 0.01) set = setIn((room = set.need));
  const h = Math.max(rowTall(row, room) * set.unit, Math.min(box.h, FULL.h * unit));
  // Each plate ends under its own points, however many lines another's names take.
  const plates = set.plates.map((plate, i) => ({ ...plate, h: plate.h - room * set.unit + set.names[i].tall }));
  return { unit: set.unit, stands: set.stands, names: set.names, plates, side: { x: set.x + wide * set.unit + BOARD.apart * unit, y: box.y + (box.h - h) / 2, w: BOARD.side.w * unit, h } };
}
