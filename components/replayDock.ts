// JSX-free, runtime imports relative — docs/agents/checks.md, "Node's TypeScript loader".

import { tableScale } from "./cardFaceModel.ts";
import { keyScale } from "./seatLayout.ts";
import { sideMargin } from "./tableFrame.ts";

const BAR_H = 62;
/** Under the bar, to the window's edge. */
const AIR = 8;
/** The list of the moves, and what the table beside it is left of its own height; with less it lies over the table. */
const MOVES = { least: 232, most: 300, share: 0.31, aspect: 1.05 };

export interface TransportSize {
  /** How much larger than on a phone the bar is drawn: as the table's own keys. */
  k: number;
  /** How tall it is, and how much of the window it takes with the air under it. */
  bar: number;
  h: number;
  /** From either edge of the window to it, and to the table over it, as a table in play stands. */
  margin: number;
  moves: { w: number; over: boolean };
}

/** How the replay's controls share the window with its table. */
export function transportSize({ width, height, bottom, left = 0, right = 0 }: { width: number; height: number; bottom: number; left?: number; right?: number }): TransportSize {
  const scale = tableScale({ width, height });
  const k = Math.max(1, keyScale(scale));
  const bar = BAR_H * k;
  const h = bar + Math.max(AIR, bottom);
  const margin = sideMargin(width, { top: 0, bottom, left, right }, scale);
  const w = Math.round(Math.min(MOVES.most, Math.max(MOVES.least, width * MOVES.share))) + right;
  return { k, bar, h, margin, moves: { w, over: width - w < (height - h) * MOVES.aspect } };
}
