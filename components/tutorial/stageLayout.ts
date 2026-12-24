// Where a lesson's hand, pile, words and keys stand on the game's own table: the table's layout, with the hand
// raised off the window's foot so that a beginner sees every card whole.
//
// JSX-free, runtime imports relative — docs/agents/checks.md, "Node's TypeScript loader".
import { CARD_H, CARD_W, FIELD_SCALE } from "../cardFaceModel.ts";
import { SEAT_LINE, seatDisc, type SeatLine } from "../seatLayout.ts";
import { seatLines, tableLayout, type Rect, type TableLayout } from "../tableLayout.ts";

const FOOT = 10;
const APART = 10;
/** The key that skips stands a little out of its row, above and below. */
const HEADER_TOP = 3;
/** The metal round the cloth, and a little cloth. */
const RIM = 17;
/** A chosen card rises into this. */
const LIFT = 20;
/** Over the keys, upright, where the hand has a row of its own. */
const OVER_KEYS = 18;
/** Three lines on their plate. */
const WORDS_H = 80;
const WORDS_W = 540;
/** Larger text takes this much of what is over the hand. */
const MOST = 0.62;
/** What a seat's hat takes over its medal. */
const HAT = 42;
/** An answer lands this far beside what it beats, of a card. */
export const LANDS = { x: 0.32, y: 0.1 };
const CARD_TALL = CARD_H(1) / CARD_W(1);

export interface StageLayout {
  /** Upright there is no table to draw: the cards lie on the floor of the room. */
  lying: boolean;
  table: TableLayout;
  k: number;
  header: { x: number; y: number; w: number };
  hand: { y: number; drawn: number; cardW: number; cardH: number; /** The left edge of each of `n` cards. */ lefts(n: number): number[] };
  /** What the lesson says, growing upwards from its foot. */
  words: { x: number; w: number; bottom: number; /** As tall as they may get before they scroll: the pile stays in sight. */ most: number };
  pile: { x: number; y: number; drawn: number; cardW: number; cardH: number };
  /** A side seat of the table's: at its own place lying down, over the pile upright. */
  seat: { at: Rect; nameLine: SeatLine; markLine: SeatLine };
  keys: { play: Rect; pass: Rect };
}

export function stageLayout(window: { width: number; height: number }, insets: { top: number; bottom: number; left: number; right: number }): StageLayout {
  const table = tableLayout({ ...window, insets, reactions: false });
  const { width, height } = window;
  const k = table.scale;
  const lying = width > height;
  const drawn = table.handCardH / CARD_H(1);
  const cardH = table.handCardH;
  const cardW = CARD_W(drawn);
  const { gioca: play, passa: pass } = table.buttons;
  const foot = lying ? height - Math.max(insets.bottom, FOOT * k) : Math.min(play.y, pass.y) - OVER_KEYS * k;
  const handY = foot - cardH;
  const from = lying ? table.handWindow.x : table.tableBox.left;
  const span = lying ? table.handWindow.w : width - table.tableBox.left - table.tableBox.right;
  const headerFoot = table.corners.menu.y + table.corners.menu.h;
  const bottom = handY - LIFT * k;
  const wordsW = Math.min(span, WORDS_W * k);
  const roomTop = lying ? table.rim.y + RIM * k : headerFoot + APART * k;
  const room = bottom - (WORDS_H + APART / 2) * Math.max(1, k) - roomTop;
  const u = table.furniture;
  const disc = seatDisc(k, "left");
  const upright = { x: (width - disc) / 2, y: headerFoot + HAT * u, w: disc, h: disc };
  const middle = upright.y + disc / 2;
  const line = (at: number): SeatLine => ({ left: table.tableBox.left, right: width - table.tableBox.right, centre: width / 2, y: middle + at * u });
  const lines = seatLines(table, "left");
  const seat = lying
    ? { at: table.seats.left, nameLine: lines.name, markLine: lines.mark }
    : { at: upright, nameLine: line(SEAT_LINE.side.name), markLine: line(SEAT_LINE.side.mark) };
  const pileTop = lying ? roomTop : seat.markLine.y + (SEAT_LINE.markH / 2 + APART) * u;
  const pileH = Math.min(CARD_H(k * FIELD_SCALE), (lying ? room : room / 2) / (1 + LANDS.y));
  const pileW = pileH / CARD_TALL;
  const pileY = lying ? roomTop + (room - pileH * (1 + LANDS.y)) / 2 : Math.max(pileTop, table.anchors.pile.y - pileH);
  return {
    lying,
    table,
    k,
    header: { x: table.corners.menu.x, y: Math.max(HEADER_TOP, table.corners.menu.y), w: width - table.corners.menu.x - Math.max(insets.right, table.corners.menu.x) },
    hand: {
      y: handY,
      drawn,
      cardW,
      cardH,
      lefts: (n) => {
        const step = Math.min(cardW + APART * k, n > 1 ? (span - cardW) / (n - 1) : 0);
        const first = from + (span - cardW - step * (n - 1)) / 2;
        return Array.from({ length: n }, (_, i) => first + step * i);
      },
    },
    words: { x: (width - wordsW) / 2, w: wordsW, bottom: height - bottom, most: Math.max(WORDS_H * Math.max(1, k), (bottom - roomTop) * MOST) },
    pile: { x: width / 2, y: pileY, drawn: pileH / CARD_H(1), cardW: pileW, cardH: pileH },
    seat,
    keys: { play, pass },
  };
}
