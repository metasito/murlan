// JSX-free, runtime imports relative — docs/agents/checks.md, "Node's TypeScript loader".

import { tableScale } from "./cardFaceModel.ts";
import { keyScale } from "./seatLayout.ts";

const BAR_H = 60;
/** The list of the moves, and what the table beside it is left of its own height; with less it lies over the table. */
const MOVES = { least: 232, most: 300, share: 0.31, aspect: 1.05 };

export interface TransportSize {
  /** How much larger than on a phone the bar is drawn: as the table's own keys. */
  k: number;
  /** How high it stands, with the home bar's margin under it. */
  h: number;
  moves: { w: number; over: boolean };
}

/** How the replay's controls share the window with its table. */
export function transportSize({ width, height, bottom, right = 0 }: { width: number; height: number; bottom: number; right?: number }): TransportSize {
  const k = Math.max(1, keyScale(tableScale({ width, height })));
  const h = BAR_H * k + bottom;
  const w = Math.round(Math.min(MOVES.most, Math.max(MOVES.least, width * MOVES.share))) + right;
  return { k, h, moves: { w, over: width - w < (height - h) * MOVES.aspect } };
}
