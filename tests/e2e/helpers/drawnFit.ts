// How a box the browser drew must sit on the rect `tableRects` solved for it: tests/e2e/tableRects.spec.ts
// applies these to the page, tests/ui-rules/drawnFit.test.ts holds them to the evidence.
import { aligned, type Align } from "../../../components/flexAlign.ts";
import type { Rect } from "../../../components/tableRects.ts";
import { TEXT_METRICS } from "../../../components/table/textMetrics.generated.ts";

/**
 * How the solver's rect holds what the page draws.
 * - `same`: to the layout's rounding.
 * - `words`: a pill. Its height and line are the plate's, and the drawn words sit in the priced rect
 *   as the solver's `aligns` says: a centred chip keeps its centre. Its width is held at linear
 *   advances on both sides: the solver's rect less its `overcount`, against the drawn box less what
 *   the renderer drew its words away from their linear width, measured in the page. A renderer that
 *   hints lands each advance on a whole pixel: CI's Chrome 156 draws "Scegli una carta da 3 a 10 per
 *   Besnik" 6.4px narrower than linear, under `HINT_PER_GLYPH`. A glyph the bundled faces lack is
 *   priced at its `fallbackEm`, or at runtime at the face's widest, which the drawn one may fall short of.
 *   A pill laid out beside another, its place and room given by that pill's drawn width, takes the
 *   `drift` the neighbour was drawn narrower than it was priced: it may sit that far outside its priced
 *   rect, and be that much wider, and is held to the rect so extended instead of to its alignment.
 *   A pill held to its room by the table (`capped`) is the room wide, not its words: its plate is held
 *   to the rect's width, whatever the renderer drew the clipped words at; or, words a hinting renderer
 *   drew narrower than the room although at linear advances they reach it, as wide as it drew them.
 * - `inside`: a knob of its own fixed size, centred in the slot the solver gives it.
 * - `line`: a seat's name. Its words are held as a pill's, and the label reserves a taller line
 *   than the font draws, under which the drawn line sits: the bottoms meet, the top may be lower.
 *   The drawn box is the union of the name and the count beside it, two boxes whose edges layout
 *   rounds separately, so a line whose linear price fits its room may fall a second `TOLERANCE`
 *   short of that price, capped or not: only its snapped price met the cap (`overcount` above 0). A
 *   line whose linear price fills the room has no second rounding to hide a clipping. Its box
 *   holds the count and the gap too, so a line drawn whole is not as narrow as its words.
 */
export type Fit = "same" | "inside" | "words" | "line";

export interface Box extends Rect {
  /**
   * A text box's words, the largest font size it sets them in, and their width twice: as drawn, and
   * at linear advances in the same font, size, tracking, case and features.
   */
  text?: { words: string; em: number; drawn: number; linear: number };
}

/** What the solver says of a rect sized by priced words: `TableRects.aligns` and `.overcount`. */
export interface Priced {
  align?: Align;
  overcount?: number;
  drift?: number;
  capped?: boolean;
}

/** Layout rounds each edge to a device pixel, and a border's half pixel to one either side. */
export const TOLERANCE = 1;

/** How far from its linear width a renderer may draw words, per glyph: `words` above. */
export const HINT_PER_GLYPH = 0.5;

const PRICED = new Set(Object.values(TEXT_METRICS.faces).flatMap((f) => Object.keys(f.advances)));
const FALLBACK: Readonly<Record<string, number>> = TEXT_METRICS.fallbackEm;
const WIDEST_EM = Math.max(...(["regular", "bold"] as const).map((face) => TEXT_METRICS.faces[face].widestGlyph / TEXT_METRICS.faces[face].upem));
const codepoint = (ch: string) => `U+${ch.codePointAt(0)!.toString(16).toUpperCase().padStart(4, "0")}`;

/** How far short of the linear price the drawn words may fall: the price of each glyph no face holds. */
export const unpriced = (text: { words: string; em: number }) =>
  [...text.words].reduce((sum, ch) => sum + (PRICED.has(ch) ? 0 : (FALLBACK[codepoint(ch)] ?? WIDEST_EM) * text.em), 0);

const near = (a: number, b: number) => Math.abs(a - b) <= TOLERANCE;
const placed = (a: Rect, b: Rect, align: Align | undefined) => align !== undefined && near(a.x, aligned(align, b.x, b.w, a.w)) && a.w <= b.w + TOLERANCE;
const within = (a: Rect, b: Rect, drift: number) => a.x >= b.x - drift - TOLERANCE && a.x + a.w <= b.x + b.w + drift + TOLERANCE;
const centre = (r: Rect) => ({ x: r.x + r.w / 2, y: r.y + r.h / 2 });

function linearly(a: Box, b: Rect, overcount: number | undefined, drift = 0, capped = false, rounding = TOLERANCE, beside = false): boolean {
  const text = a.text!;
  if (overcount === undefined) return false;
  if (capped && Math.abs(a.w - b.w) <= drift + TOLERANCE) return true;
  const hinted = text.drawn - text.linear;
  if (Math.abs(hinted) > HINT_PER_GLYPH * [...text.words].length) return false;
  if (text.drawn > a.w + TOLERANCE) return false;
  if (capped && a.w < b.w && a.w - hinted >= b.w && (beside || Math.abs(a.w - text.drawn) <= TOLERANCE)) return true;
  const [drawn, solved] = [a.w - hinted, b.w - overcount];
  return drawn <= solved + drift + TOLERANCE && solved - drawn <= unpriced(text) + drift + rounding;
}

export const fits: Record<Fit, (a: Box, b: Rect, priced: Priced) => boolean> = {
  same: (a, b) => near(a.x, b.x) && near(a.y, b.y) && near(a.w, b.w) && near(a.h, b.h),
  inside: (a, b) => near(centre(a).x, centre(b).x) && near(centre(a).y, centre(b).y) && a.w <= b.w + TOLERANCE && a.h <= b.h + TOLERANCE,
  words: (a, b, p) => near(a.y, b.y) && near(a.h, b.h) && (p.drift ? within(a, b, p.drift) : placed(a, b, p.align)) && linearly(a, b, p.overcount, p.drift, p.capped),
  line: (a, b, p) =>
    near(a.y + a.h, b.y + b.h) && a.y >= b.y - TOLERANCE && placed(a, b, p.align) && linearly(a, b, p.overcount, 0, p.capped, p.capped && !p.overcount ? TOLERANCE : 2 * TOLERANCE, true),
};
