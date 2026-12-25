// Where a table being laid has its things: the chosen back large in the light under its name, the
// deck to choose from along the near edge, and the cloths beside them.
//
// JSX-free, runtime imports relative — docs/agents/checks.md, "Node's TypeScript loader".
import { CARD_BACK_H, CARD_BACK_W } from "./cardFaceModel.ts";
import { Spacing } from "../lib/tokens.ts";

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface LookPlaces {
  /** All of it, which is taller than the room where that is too low. */
  h: number;
  name: Box;
  chosen: Box;
  /** Each back where it stands when not chosen; its foot is past the near edge. */
  deck: Box[];
  cloths: Box[];
  /** Of a cloth's box, its picture without its name. */
  swatch: number;
}

/** How far the chosen back stands out of the deck. */
export const RAISED = 20;
const TALL = CARD_BACK_H(1) / CARD_BACK_W(1);
/** How much of a back in the deck stands over the near edge. */
const STANDS = 0.66;
const BACK = { most: 96, ofCell: 0.86 };
/** How much taller a leaning back is than one that stands straight. */
const LEANT = 1.09;
const CHOSEN = { most: 190, least: 88, aside: 0.13 };
const CLOTH = { w: 78, h: { least: 34, most: 58 }, name: 37, between: Spacing.sm, across: 2 };
const GAP = { columns: 28, rows: 14 };
const NAME_H = 74;
/** Between the table's rim and the chosen back's upper corner. */
const UNDER_RIM = 8;

interface Room {
  w: number;
  h: number;
  /** From the foot of the page to the window's near edge. */
  foot: number;
  lying: boolean;
  backs: number;
  cloths: number;
  /** How much taller the names stand for the player's text size. */
  text?: number;
}

function gridOf(count: number, across: number, at: Box, gap: number): Box[] {
  const rows = Math.ceil(count / across);
  const w = (at.w - (across - 1) * gap) / across;
  const h = (at.h - (rows - 1) * gap) / rows;
  return Array.from({ length: count }, (_, i) => ({ x: at.x + (i % across) * (w + gap), y: at.y + Math.floor(i / across) * (h + gap), w, h }));
}

export function lookPlaces({ w, h, foot, lying, backs, cloths, text = 1 }: Room): LookPlaces {
  const nameH = CLOTH.name * text;
  const across = lying ? CLOTH.across : cloths / CLOTH.across;
  const rows = Math.ceil(cloths / across);
  const clothsW = lying ? CLOTH.w * across + CLOTH.between * (across - 1) : w;
  const deckW = lying ? w - clothsW - GAP.columns : w;
  const cell = deckW / backs;
  const backW = Math.min(BACK.most, cell * BACK.ofCell);
  const backH = backW * TALL;
  const stands = backH * STANDS;
  const gridH = (swatch: number) => rows * (swatch + nameH) + (rows - 1) * CLOTH.between;
  const deckAt = (all: number) => Array.from({ length: backs }, (_, i) => ({ x: (i + 0.5) * cell - backW / 2, y: all + foot - stands, w: backW, h: backH }));

  if (lying) {
    const all = Math.max(h, gridH(CLOTH.h.least));
    const swatch = Math.min(CLOTH.h.most, (all - (rows - 1) * CLOTH.between) / rows - nameH);
    const room = all + foot - stands;
    const ch = Math.min(CHOSEN.most * TALL, (room - UNDER_RIM) / LEANT);
    const cw = ch / TALL;
    const x = deckW * (1 - CHOSEN.aside) - cw;
    const grid = gridH(swatch);
    return {
      h: all,
      name: { x: 0, y: (room - NAME_H * text) / 2, w: x - GAP.columns, h: NAME_H * text },
      chosen: { x, y: (room + UNDER_RIM - ch) / 2, w: cw, h: ch },
      deck: deckAt(all),
      cloths: gridOf(cloths, across, { x: w - clothsW, y: (all - grid) / 2, w: clothsW, h: grid }, CLOTH.between),
      swatch,
    };
  }
  const grid = gridH(CLOTH.h.least);
  const under = NAME_H * text + grid + stands - foot + RAISED + 3 * GAP.rows;
  const all = Math.max(h, under + CHOSEN.least * TALL * LEANT);
  const room = all - under;
  const ch = Math.min(CHOSEN.most * TALL, room / LEANT);
  const gridY = all + foot - stands - RAISED - GAP.rows - grid;
  return {
    h: all,
    name: { x: 0, y: 0, w, h: NAME_H * text },
    chosen: { x: (w - ch / TALL) / 2, y: NAME_H * text + GAP.rows + (room - ch) / 2, w: ch / TALL, h: ch },
    deck: deckAt(all),
    cloths: gridOf(cloths, across, { x: 0, y: gridY, w, h: grid }, CLOTH.between),
    swatch: CLOTH.h.least,
  };
}

/** A back's lean in the deck. */
export const lean = (i: number, count: number) => (i - (count - 1) / 2) * 2.5;
