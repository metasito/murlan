// Where everything stands in every room: the places of the table, large, under them one line of words, and one row
// with what is chosen on its left and the one button at its end. Upright the choices stand over the button.
//
// JSX-free, runtime imports relative — docs/agents/checks.md, "Node's TypeScript loader".
import type { Box } from "../homeCardField.ts";
import { Spacing, TOUCH_TARGET_MIN } from "../../lib/tokens.ts";
import { FRAME_TALL } from "../parts/frameModel.ts";
import { underFrame } from "../parts/underFrame.ts";
import { roomWindow, stageChrome, type Chrome, type Insets, type Title } from "./stageChrome.ts";

/** The most players a room seats. */
export const SEATS = 4;

export interface PlacesLayout {
  landscape: boolean;
  /** How large the design is drawn here: 1 on an 844 × 390 window, or 390 × 844 upright. */
  k: number;
  back: Box;
  title: Title;
  places: {
    x: number;
    /** The first row of portraits' upper edge, and from one row to the next. */
    y: number;
    rowH: number;
    span: number;
    w: number;
    gap: number;
    /** Below a portrait's upper edge: its name, and the key under it. */
    nameY: number;
    nameSize: number;
    keyY: number;
    keyH: number;
  };
  line: Box;
  /** How large that line's words are drawn: on a tablet they are read from further off than the rest grows. */
  lineK: number;
  /** How many play, how long, and both together where only one of them is asked. */
  table: Box;
  format: Box;
  choices: Box;
  action: Box;
}

/** What placing somebody needs of it. */
export type RowLayout = Pick<PlacesLayout, "k" | "landscape" | "places">;

/** What the choices of a row lying down take, and what is between any two of its things. */
const ROW = { table: 208, format: 312, formatLeast: 190, action: 200, gap: Spacing.md };
/** What says no, what asks somebody in and what sets a bot are keys of one height. */
const KEY_H = 36;

function rowOf(x: number, span: number, y: number, h: number, k: number): Pick<PlacesLayout, "table" | "format" | "choices" | "action"> {
  const gap = ROW.gap * k;
  const table = Math.max(SEATS * TOUCH_TARGET_MIN, ROW.table * k);
  const format = Math.max(ROW.formatLeast, Math.min(ROW.format * k, span - table - 2 * gap - ROW.action * k));
  const choices = table + gap + format;
  return {
    table: { x, y, w: table, h },
    format: { x: x + table + gap, y, w: format, h },
    choices: { x, y, w: choices, h },
    action: { x: x + choices + gap, y, w: span - choices - gap, h },
  };
}

function lying({ landscape, k, kv, at, x, span, back, title, first, last }: Chrome): PlacesLayout {
  const keyH = KEY_H * Math.max(1, k);
  // What the name and the key under it leave above the line, with the hollow of a pair around them, on a window where neither gets smaller.
  const w = Math.min(134 * k, (190 * kv - underFrame(0, 0, k).keyY - keyH) / FRAME_TALL);
  const h = Math.max(48, 56 * kv);
  return {
    landscape,
    k,
    back,
    title,
    places: { x, y: first, rowH: 0, span, w, gap: Math.min(44 * k, (span - SEATS * w) / (SEATS - 1)), ...underFrame(w, FRAME_TALL, k), keyH },
    line: { x, y: at(278), w: span, h: 20 * kv },
    lineK: k,
    ...rowOf(x, span, last - h, h, k),
  };
}

function board({ landscape, k, kv: u, at, x, span, back, title, first, last }: Chrome): PlacesLayout {
  const w = 236 * u;
  const h = 78 * u;
  const under = underFrame(w, FRAME_TALL, k);
  const keyH = 42 * u;
  const line = at(582);
  return {
    landscape,
    k,
    back,
    title,
    places: { x, y: first, rowH: 0, span, w, gap: Math.min(52 * u, (span - SEATS * w) / (SEATS - 1)), ...under, keyH },
    line: { x, y: line, w: span, h: 40 * u },
    lineK: 1.4 * u,
    ...rowOf(x, span, last - h, h, k),
  };
}

function upright({ landscape, k, kv, at, x, span, back, title, last }: Chrome): PlacesLayout {
  const keyH = KEY_H * Math.max(1, k);
  const tall = Math.min(152 * kv, 196 * kv - underFrame(0, 0, k).keyY - keyH);
  const w = Math.min(span * 0.36, tall / FRAME_TALL);
  const row = (y: number): Box => ({ x, y: at(y), w: span, h: Math.max(TOUCH_TARGET_MIN, 58 * kv) });
  const button = Math.max(48, 60 * kv);
  return {
    landscape,
    k,
    back,
    title,
    places: { x, y: at(66), rowH: 214 * kv, span, w, gap: Math.min(56 * k, span - 2 * w), ...underFrame(w, FRAME_TALL, k), keyH },
    line: { x, y: at(494), w: span, h: 48 * kv },
    lineK: k,
    table: row(626),
    format: row(556),
    choices: row(626),
    action: { x, y: last - button, w: span, h: button },
  };
}

const STAGES = { lying, board, upright };

export function placesLayout(window: { width: number; height: number }, insets: Insets): PlacesLayout {
  const room = roomWindow(window);
  const chrome = stageChrome(room, insets);
  return STAGES[chrome.stage](chrome);
}

/** Of the gap between two places: what parts partners and what parts the pairs, and how far their hollow reaches past their frames. Wider where the row leaves room at its ends, for the names. */
const PAIRED = { near: 0.5, apart: 1, out: null };
const PAIRED_WIDE = { near: 0.75, apart: 1.25, out: 0.38 };
const pairing = ({ landscape, places: { span, w, gap } }: RowLayout) => (landscape && span - SEATS * w >= 4 * gap ? PAIRED_WIDE : PAIRED);

/** The middle and the upper edge of place `slot` of `count`: in one row, or upright in rows of two; `pairs` parts the first two from the last two. */
export function placeAt(layout: RowLayout, slot: number, count: number, pairs: boolean): { x: number; y: number } {
  const { landscape, places: { x, y, rowH, span, w, gap } } = layout;
  const paired = pairing(layout);
  const abreast = landscape ? count : 2;
  const row = Math.floor(slot / abreast);
  const inRow = Math.min(abreast, count - row * abreast);
  const near = pairs && landscape ? gap * paired.near : gap;
  const apart = pairs && landscape ? gap * paired.apart : 0;
  const all = inRow * w + (inRow - 1) * near + apart;
  const col = slot - row * abreast;
  return { x: x + (span - all) / 2 + w / 2 + col * (w + near) + (col > 1 ? apart : 0), y: y + row * rowH };
}

const TRAY_IN = 8;
/** Past the frames to the sides, and over and under what they hold. */
const trayPad = (layout: RowLayout) => {
  const { k, places: { gap } } = layout;
  const paired = pairing(layout);
  const over = Math.min(TRAY_IN * k, gap * 0.3);
  return { side: paired.out === null ? over : gap * paired.out, over };
};

/** How wide the name under a frame of a pair may be, clear of their hollow's edge and of the other's name. */
export const pairNameRoom = (layout: RowLayout): number => layout.places.w + Math.min(2 * trayPad(layout).side, layout.places.gap * pairing(layout).near) - 4;

/** The hollow the first two or the last two stand in, theirs together; it ends under their names where nobody has a key (`keys`). */
export function pairBox(layout: RowLayout, pair: number, count: number, keys = true): Box {
  const { places: { w, keyY, keyH } } = layout;
  const [from, to] = [placeAt(layout, pair * 2, count, true), placeAt(layout, pair * 2 + 1, count, true)];
  const { side, over } = trayPad(layout);
  return { x: from.x - w / 2 - side, y: from.y - over, w: to.x - from.x + w + 2 * side, h: keyY + (keys ? keyH : 0) + 2 * over };
}

export interface WaitingLayout extends PlacesLayout {
  /** What belongs to the room: its code, sending it on, and the bots that can fill it. */
  code: Box;
  share: Box;
  bots: Box;
  /** What is waited for, where there is nothing to press yet. */
  status: Box;
}

const CODE_W = 214;

/** The same places and the same row, with the code beside the title and the bots where a table is chosen elsewhere: here that is settled. */
export function waitingLayout(window: { width: number; height: number }, insets: Insets): WaitingLayout {
  const layout = placesLayout(window, insets);
  const { landscape, k, back, title, table, format, action } = layout;
  const gap = 10 * k;
  if (landscape) {
    const end = action.x + action.w;
    const code = CODE_W * k;
    const at = { y: back.y, h: back.h };
    const x = end - back.w - gap - code;
    const bots = table.x + format.w + (format.x - table.x - table.w);
    return {
      ...layout,
      title: { ...title, w: x - 2 * gap - title.x },
      code: { ...at, x, w: code },
      share: { ...at, x: end - back.w, w: back.w },
      format: { ...format, x: table.x },
      bots: { ...table, x: bots },
      status: { ...action, x: bots, w: end - bots },
    };
  }
  const share = Math.max(TOUCH_TARGET_MIN, table.h);
  const code = Math.min(CODE_W * k, (table.w - share - 2 * gap) * 0.62);
  const next = table.x + code + gap;
  return {
    ...layout,
    code: { ...table, w: code },
    share: { ...table, x: next, w: share },
    bots: { ...table, x: next + share + gap, w: table.x + table.w - next - share - gap },
    status: action,
  };
}
