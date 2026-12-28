// The figures at the table that answer a reaction with their own face, by seat.
//
// JSX-free, runtime imports none — docs/agents/checks.md, "Node's TypeScript loader".

import type { Act } from "./figureActModel.ts";

type Play = (act: Act) => void;
const figures = new Map<number, Play>();

/** The figure of `seat` stands at the table until the returned call. */
export function standsIn(seat: number, play: Play): () => void {
  figures.set(seat, play);
  return () => {
    if (figures.get(seat) === play) figures.delete(seat);
  };
}

/** The reactions a face says better than a picture. */
const ACT_OF: Readonly<Record<string, Act>> = { "😂": "laugh", "😤": "rage", "😱": "awe" };

/** How the figure of `seat` says `glyph` itself, or null where it has no face for it or does not stand at the table. */
export function saidByFigure(seat: number, glyph: string): (() => void) | null {
  const play = figures.get(seat);
  return play && glyph in ACT_OF ? () => play(ACT_OF[glyph]) : null;
}
