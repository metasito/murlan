// The one framed card a page about an account stands in, and an empty page too: where it lies, what of it the
// figure's leaf takes, and how it is laid while a keyboard leaves it a strip of the window.
//
// JSX-free, runtime imports relative — docs/agents/checks.md, "Node's TypeScript loader".
import type { Page } from "./pageFrame.ts";
import { FRAME_TALL, FRAME_WINDOW } from "./parts/frameModel.ts";
import { Spacing } from "../lib/tokens.ts";

/** What a keyboard leaves of the window: from here to there. */
export interface Left {
  from: number;
  to: number;
}

export interface CardPlace {
  /** The way back stands beside the card and not over it. */
  beside: boolean;
  /** Where the title row begins, and the ground the card may lie on: all of it in the page's own points. */
  head: number;
  ground: { x: number; top: number; foot: number };
  x: number;
  y: number;
  w: number;
  h: number;
  /** The figure's leaf, which is all there is of the card while it is shut; none where the words need its room. */
  leaf: { w: number; h: number } | null;
  /** Which way it opens. */
  along: "x" | "y";
  /** Where a notice stands while there is no title row for it: in the leaf, or where that is narrow from under the way back into it. The figure gives way to it. */
  notice: { left: number; width: number; middle: number } | null;
  /** Only a strip is left: one field at a time, and its key beside it. */
  strip: boolean;
  /** The words' column, from the card's own corner. */
  column: { x: number; y: number; w: number; h: number };
}

/** The tallest it lies on a large window, and the widest it lies for its height. */
const MOST = { h: 372, across: 3 };
/** A page this tall under its title row has the card there. */
const ROOMY = 360;
/** Lower than this the card gives its words some of its own edge. */
const LOW = 300;
/** What stands over and under a form's rows, and how tall they are. */
export const FORM = { head: 44, foot: 48 };
const ROW = { least: 44, most: 52 };
const GAP = { least: Spacing.xs, most: Spacing.cosy };
/** Lower than this the rows of a form no longer stand over each other. */
const stacked = (rows: number) => 2 * PAD.low + FORM.head + FORM.foot + rows * ROW.least + (rows + 1) * GAP.least;
/** What a column of fields with their reasons in them takes, and the least a figure is still seen in. */
const COLUMN = { w: 364, stripW: 520, stripOfThree: 662 };
const LEAF = { least: 110, upright: 0.8 };
const PAD = { beside: Spacing.wide, end: Spacing.roomy, y: Spacing.md, low: Spacing.snug, strip: Spacing.cosy };
/** Between the card and a keyboard, or the window's edge over it. */
const EDGE = Spacing.sm;

/** How tall the words of a page with nothing on it stand under the figure, and the fields of a form with their key. */
export const EMPTY_NEEDS = 260;
export const FORM_NEEDS = 350;
/** And two lines of words under that key, with what they lack of a finger's height for what is pressed in them. */
export const FOOT_NEEDS = 57;

/** `needs` is how tall the words stand where they are under the figure, `headed` for a page that keeps its title row, `rows` for one that is typed in, with as many of them, `abreast` for how many fields a strip sets side by side before the figure has any of it, `foot` for what one of its views has under the key: the figure leaves room for it in all of them, and the card is as much shorter where it is not `stands`. */
export function cardPlace(page: Page, { needs, headed = false, rows = 0, abreast = 1, text = 1, left = null, foot }: { needs: number; headed?: boolean; rows?: number; abreast?: number; text?: number; left?: Left | null; foot?: { h: number; stands: boolean } }): CardPlace {
  const { lying, head, across } = page;
  const window = page.top + page.h + page.foot;
  const to = left ? left.to - EDGE : window - page.foot;
  const beside = lying && !headed && (left !== null || page.h < ROOMY);
  const from = left?.from ?? 0;
  const top = from + (beside ? (left ? Math.min(head.y, EDGE) : head.y) : page.top);
  const most = Math.max(0, to - top);
  const aside = beside ? head.back + head.gap : 0;
  const room = across - aside;
  const at = (w: number, h: number) => ({ beside, head: from + head.y, ground: { x: page.left + aside, top, foot: window - to }, x: page.left + aside + (room - w) / 2, y: Math.round(top + (most - h) / 2), w, h, notice: null });

  if (!lying) {
    const said = (needs + (foot?.h ?? 0)) * text;
    const face = Math.min(across * LEAF.upright, most - said);
    const leaf = face >= LEAF.least ? { w: across, h: face } : null;
    const h = Math.min(most, (leaf?.h ?? 0) + (foot?.stands === false ? needs * text : said));
    const under = leaf?.h ?? 0;
    return { ...at(across, h), y: top, leaf, along: "y", strip: false, column: { x: PAD.end, y: under + PAD.y, w: across - 2 * PAD.end, h: h - under - 2 * PAD.y } };
  }

  const strip = rows > 0 && most < stacked(rows);
  const h = Math.min(most, MOST.h);
  const w = strip ? room : Math.min(room, h * MOST.across);
  const stripW = abreast > 2 ? COLUMN.stripOfThree : COLUMN.stripW;
  const words = (strip ? stripW : COLUMN.w) * text;
  const wished = Math.min(h / FRAME_TALL, Math.max(LEAF.least, w - words));
  const leafW = strip ? (w - h >= stripW ? h : 0) : w - wished >= Math.min(words, w - LEAF.least) ? wished : 0;
  const leaf = leafW > 0 ? { w: leafW, h } : null;
  const x = leafW > 0 ? leafW + PAD.beside : PAD.end;
  const y = strip ? PAD.strip : h < LOW ? PAD.low : PAD.y;
  const placed = at(w, h);
  return { ...placed, notice: beside && leaf ? noticeIn(page, placed, leaf) : null, leaf, along: "x", strip, column: { x, y, w: w - x - PAD.end, h: h - 2 * y } };
}

/** What a notice needs across, and half of what three lines of it stand in. */
const NOTICE = { w: 150, half: 32 };

function noticeIn({ left, head }: Page, card: { head: number; x: number; y: number }, leaf: { w: number }) {
  const metal = FRAME_WINDOW.inset * leaf.w;
  const [from, to] = [card.x + metal + Spacing.xs, card.x + leaf.w - metal - Spacing.xs];
  return to - from >= NOTICE.w ? { left: from, width: to - from, middle: card.y + metal + Spacing.xs + NOTICE.half } : { left, width: to - left, middle: card.head + head.back + Spacing.xs + NOTICE.half };
}

/** How far the leaf's window reaches before the metal that goes with the other half. */
export const leafWindow = (leaf: { w: number; h: number }, along: "x" | "y") => (along === "x" ? leaf.w - FRAME_WINDOW.inset * leaf.w : leaf.h - FRAME_WINDOW.inset * Math.min(leaf.w, leaf.h / FRAME_TALL));

/** How tall, in whole points, `rows` of a form are and what is between them, where `head` and `foot` stand over and under them; a row grows once there is `air` between them. */
export function formRows(rows: number, h: number, head: number, foot: number, air: number = GAP.least): { row: number; gap: number } {
  const row = Math.min(ROW.most, Math.max(ROW.least, Math.floor((h - head - foot - (rows + 1) * air) / rows)));
  return { row, gap: Math.min(GAP.most, Math.max(GAP.least, Math.floor((h - head - foot - rows * row) / (rows + 1)))) };
}

/** Whether `rows` of a form and its key are whole in `h` under a head so tall. */
export const formFits = (rows: number, h: number, head: number): boolean => head + FORM.foot + rows * ROW.least + (rows + 1) * GAP.least <= h;
