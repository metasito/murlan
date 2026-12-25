// Where everything stands in a room where people come together: the places of the table, large, and
// under them one line of words and one row with what belongs to the room on its left and the one button.
//
// JSX-free, runtime imports relative — docs/agents/checks.md, "Node's TypeScript loader".
import type { Box } from "../homeCardField.ts";
import { TOUCH_TARGET_MIN } from "../../lib/tokens.ts";
import { SEATS } from "./roomLayout.ts";
import { stageChrome, type Chrome, type Insets, type Title } from "./stageChrome.ts";

export interface PlacesLayout {
  landscape: boolean;
  /** How large the design is drawn here: 1 on an 844 × 390 window, or 390 × 844 upright. */
  k: number;
  back: Box;
  title: Title;
  /** Beside the title or in a row of its own: what can be set about the match, or how the room is doing. */
  top: Box;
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
  left: Box;
  action: Box;
}

/** What placing somebody needs of it. */
export type RowLayout = Pick<PlacesLayout, "k" | "landscape" | "places">;

const CARD_TALL = 1.4;
function lying({ landscape, k, kv, at, x: safe, span, back, title }: Chrome): PlacesLayout {
  const nameSize = Math.max(15, 17 * k);
  const keyH = 28 * Math.max(1, k);
  // What the name and the key under it leave above the line, with the hollow of a pair around them, on a window where neither gets smaller.
  const w = Math.min(134 * k, Math.min(146 * kv, 190 * kv - nameSize * 1.25 - keyH - 6 * k) / CARD_TALL);
  const nameY = Math.min(151 * kv, w * CARD_TALL + 6 * k);
  const left = span * 0.56;
  const between = 20 * k;
  const barY = at(308);
  const barH = Math.max(48, 52 * kv);
  return {
    landscape,
    k,
    back,
    title,
    top: { x: safe + span * 0.52, y: back.y, w: span * 0.48, h: back.h },
    places: {
      x: safe,
      y: at(76),
      rowH: 0,
      span,
      w,
      gap: Math.min(44 * k, (span - SEATS * w) / (SEATS - 1)),
      nameY,
      nameSize,
      keyY: nameY + nameSize * 1.25,
      keyH,
    },
    line: { x: safe, y: at(283), w: span, h: 20 * kv },
    lineK: k,
    left: { x: safe, y: barY, w: left - between, h: barH },
    action: { x: safe + left, y: barY, w: span - left, h: barH + 4 * k },
  };
}

function board({ landscape, k, kv: u, at, x, span, back, title }: Chrome): PlacesLayout {
  const w = 210 * u;
  const left = span * 0.56;
  return {
    landscape,
    k,
    back,
    title,
    top: { x: x + span * 0.56, y: back.y, w: span * 0.44, h: 66 * u },
    places: {
      x,
      y: at(156),
      rowH: 0,
      span,
      w,
      gap: Math.min(52 * u, (span - SEATS * w) / (SEATS - 1)),
      nameY: w * CARD_TALL + 14 * u,
      nameSize: 25 * u,
      keyY: w * CARD_TALL + 52 * u,
      keyH: 42 * u,
    },
    line: { x, y: at(588), w: span, h: 40 * u },
    lineK: 1.65 * u,
    left: { x, y: at(662), w: left - 28 * u, h: 80 * u },
    action: { x: x + left, y: at(662), w: span - left, h: 86 * u },
  };
}

function upright({ landscape, k, kv, at, x: safe, span, back, title }: Chrome): PlacesLayout {
  const nameSize = Math.max(14, 17 * k);
  const keyH = 28 * Math.max(1, k);
  const tall = Math.min(152 * kv, (214 - 28) * kv - nameSize * 1.25 - keyH);
  const w = Math.min(span * 0.36, tall / CARD_TALL);
  return {
    landscape,
    k,
    back,
    title,
    top: { x: safe, y: at(548), w: span, h: Math.max(TOUCH_TARGET_MIN, 60 * kv) },
    places: {
      x: safe,
      y: at(78),
      rowH: 214 * kv,
      span,
      w,
      gap: Math.min(56 * k, span - 2 * w),
      nameY: tall + 4 * kv,
      nameSize,
      keyY: tall + 4 * kv + nameSize * 1.25,
      keyH,
    },
    line: { x: safe, y: at(494), w: span, h: 48 * kv },
    lineK: k,
    left: { x: safe, y: at(622), w: span, h: Math.max(TOUCH_TARGET_MIN, 58 * kv) },
    action: { x: safe, y: at(696), w: span, h: Math.max(48, 60 * kv) },
  };
}

const STAGES = { lying, board, upright };

export function placesLayout(window: { width: number; height: number }, insets: Insets): PlacesLayout {
  const chrome = stageChrome(window, insets);
  return STAGES[chrome.stage](chrome);
}

/** The middle and the upper edge of place `slot` of `count`: in one row, or upright in rows of two; `pairs` parts the first two from the last two. */
export function placeAt({ landscape, places: { x, y, rowH, span, w, gap } }: RowLayout, slot: number, count: number, pairs: boolean): { x: number; y: number } {
  const abreast = landscape ? count : 2;
  const row = Math.floor(slot / abreast);
  const inRow = Math.min(abreast, count - row * abreast);
  const near = pairs && landscape ? gap * 0.5 : gap;
  const apart = pairs && landscape ? gap : 0;
  const all = inRow * w + (inRow - 1) * near + apart;
  const col = slot - row * abreast;
  return { x: x + (span - all) / 2 + w / 2 + col * (w + near) + (col > 1 ? apart : 0), y: y + row * rowH };
}

const TRAY_IN = 8;

/** The hollow the first two or the last two stand in, theirs together. */
export function pairBox(layout: RowLayout, pair: number, count: number): Box {
  const { k, places: { w, gap, keyY, keyH } } = layout;
  const [from, to] = [placeAt(layout, pair * 2, count, true), placeAt(layout, pair * 2 + 1, count, true)];
  const pad = Math.min(TRAY_IN * k, gap * 0.3);
  return { x: from.x - w / 2 - pad, y: from.y - pad, w: to.x - from.x + w + 2 * pad, h: keyY + keyH + 2 * pad };
}

export interface WaitingLayout extends PlacesLayout {
  /** What belongs to the room: its code, sending it on, and the bots that can fill it. */
  code: Box;
  share: Box;
  bots: Box;
}

/** Of the row beside the button: what the length of the match takes, the bots the rest. */
const LENGTH_W = 0.64;

/** The same places, with the code beside the title and the row under them shared out: its button is only as wide as its word. */
export function waitingLayout(window: { width: number; height: number }, insets: Insets): WaitingLayout {
  const layout = placesLayout(window, insets);
  const { landscape, k, left, action } = layout;
  const gap = 10 * k;
  const end = action.x + action.w;
  const button = landscape ? Math.max(168, 250 * k) : action.w;
  const row = landscape ? { ...left, w: end - button - 1.5 * gap - left.x } : left;
  if (landscape) {
    const h = Math.max(TOUCH_TARGET_MIN, row.h);
    const line = { y: layout.back.y + (layout.back.h - h) / 2, h };
    const code = 214 * k;
    const length = (row.w - gap) * LENGTH_W;
    return {
      ...layout,
      title: { ...layout.title, w: end - h - 2 * gap - code - layout.title.x },
      action: { ...action, x: end - button, w: button },
      code: { ...line, x: end - h - gap - code, w: code },
      share: { ...line, x: end - h, w: h },
      top: { ...row, w: length },
      bots: { ...row, x: row.x + length + gap, w: row.w - gap - length },
    };
  }
  const share = Math.max(TOUCH_TARGET_MIN, row.h);
  const code = Math.min(214 * k, (row.w - share - 2 * gap) * 0.62);
  const next = row.x + code + gap;
  return {
    ...layout,
    action: { ...action, x: end - button, w: button },
    code: { ...row, w: code },
    share: { ...row, x: next, w: share },
    bots: { ...row, x: next + share + gap, w: row.x + row.w - next - share - gap },
  };
}
