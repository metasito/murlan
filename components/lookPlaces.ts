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
const STANDS = 0.8;
const BACK = { most: 96, ofCell: 0.86 };
/** How much taller a leaning back is than one that stands straight. */
const LEANT = 1.09;
const CHOSEN = { most: 190, least: 88, aside: 0.13 };
/** A cloth's sample: the room it takes of a page lying down, how high it is to its width, and the line its name has under it. */
const CLOTH = { w: { least: 78, most: 112, share: 0.145 }, tall: 0.68, least: 40, name: 21, between: Spacing.sm, apart: 24, across: 2 };
/** The pixels of the piece of the table a sample is drawn from (scripts/bake-table-light.mjs), and of a large back (scripts/bake-card-art.mjs). */
export const SAMPLE = { w: 480, h: 320 };
export const LARGE_BACK = { w: 630, h: 882 };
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

function gridOf(count: number, across: number, at: Box, gap: number, rowGap = gap): Box[] {
  const rows = Math.ceil(count / across);
  const w = (at.w - (across - 1) * gap) / across;
  const h = (at.h - (rows - 1) * rowGap) / rows;
  return Array.from({ length: count }, (_, i) => ({ x: at.x + (i % across) * (w + gap), y: at.y + Math.floor(i / across) * (h + rowGap), w, h }));
}

export function lookPlaces({ w, h, foot, lying, backs, cloths, text = 1 }: Room): LookPlaces {
  const nameH = CLOTH.name * text;
  const across = lying ? CLOTH.across : cloths / CLOTH.across;
  const rows = Math.ceil(cloths / across);
  const each = lying ? Math.max(CLOTH.w.least, Math.min(CLOTH.w.most, w * CLOTH.w.share)) : (w - (across - 1) * CLOTH.between) / across;
  const clothsW = each * across + CLOTH.between * (across - 1);
  const deckW = lying ? w - clothsW - GAP.columns : w;
  const cell = deckW / backs;
  const backW = Math.min(BACK.most, cell * BACK.ofCell);
  const backH = backW * TALL;
  const stands = backH * STANDS;
  const gridH = (swatch: number) => rows * (swatch + nameH) + (rows - 1) * CLOTH.between;
  const deckAt = (all: number) => Array.from({ length: backs }, (_, i) => ({ x: (i + 0.5) * cell - backW / 2, y: all + foot - stands, w: backW, h: backH }));

  if (lying) {
    const all = Math.max(h, gridH(CLOTH.least));
    const swatch = Math.min(each * CLOTH.tall, (all - (rows - 1) * CLOTH.between) / rows - nameH);
    const room = all + foot - stands;
    const ch = Math.min(CHOSEN.most * TALL, (room - UNDER_RIM) / LEANT);
    const cw = ch / TALL;
    const x = deckW * (1 - CHOSEN.aside) - cw;
    // From the page's first line to its last, as far as the rows still read as one block.
    const apart = Math.min(CLOTH.apart, (all - rows * (swatch + nameH)) / (rows - 1));
    const grid = rows * (swatch + nameH) + (rows - 1) * apart;
    return {
      h: all,
      name: { x: 0, y: (room - NAME_H * text) / 2, w: x - GAP.columns, h: NAME_H * text },
      chosen: { x, y: (room + UNDER_RIM - ch) / 2, w: cw, h: ch },
      deck: deckAt(all),
      cloths: gridOf(cloths, across, { x: w - clothsW, y: (all - grid) / 2, w: clothsW, h: grid }, CLOTH.between, apart),
      swatch,
    };
  }
  const besides = NAME_H * text + stands - foot + RAISED + 3 * GAP.rows + CHOSEN.least * TALL * LEANT;
  const swatch = Math.max(CLOTH.least, Math.min(each * CLOTH.tall, (h - besides - (rows - 1) * CLOTH.between) / rows - nameH));
  const grid = gridH(swatch);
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
    swatch,
  };
}

/** A back's lean in the deck. */
export const lean = (i: number, count: number) => (i - (count - 1) / 2) * 2.5;
