// Where a lesson's hand, pile, words and keys stand on the game's own table: lying down the table's layout and its
// held hand, and upright, where no table is drawn, two rows on the floor of the room.
//
// JSX-free, runtime imports relative — docs/agents/checks.md, "Node's TypeScript loader".
import { CARD_H, CARD_W, handCardSize, type HandCardSize } from "../cardFaceModel.ts";
import { layoutHandRow } from "../handLayout.ts";
import { SEAT_LINE, seatDisc, type SeatLine } from "../seatLayout.ts";
import { pileScale, seatLines, tableLayout, type Rect, type TableLayout } from "../tableLayout.ts";

const APART = 10;
/** The hand the lesson begins with. */
const WIDEST = 18;
/** The key that skips stands a little out of its row, above and below. */
const HEADER_TOP = 3;
/** Upright a chosen card rises into this. */
const LIFT = 20;
/** The most cards upright in one row, past which there are two, and how much of a card the row over it leaves in sight. */
const ROW = { most: 9, shown: 0.62 };
/** Over the keys, upright, where the hand has a row of its own. */
const OVER_KEYS = 18;
/** Three lines on their plate. */
const WORDS_H = 80;
const WORDS_W = 540;
/** They stand as high as the round corners of the table, and as much narrower the larger it is. */
const CORNER = 40;
const CORNER_LEAST = 0.4;
/** Larger text takes this much of what is over the hand. */
const MOST = 0.62;
/** The words and the pile under them stand this much lower than the table's own pile, where the hand leaves it: two lines are then clear of the rim. */
const LOWER = 12;
/** What a seat's hat takes over its medal. */
const HAT = 42;

/** A card of the hand at rest: its left top corner, and its lean. */
export interface Held {
  x: number;
  y: number;
  rot: number;
}

export interface StageLayout {
  /** Upright there is no table to draw: the cards lie on the floor of the room. */
  lying: boolean;
  table: TableLayout;
  /** The same table with the lesson's seat and pile on it, for the pile's own cards: upright they are drawn as large as there is room. */
  felt: TableLayout;
  k: number;
  header: { x: number; y: number; w: number };
  hand: { drawn: number; cardW: number; cardH: number; /** How far a chosen card rises. */ lift: number; /** Where each of `n` cards is held. */ places(n: number): Held[] };
  /** What the lesson says, growing upwards from its foot: over the pile lying down, and over the hand upright. */
  words: { x: number; w: number; bottom: number; /** As tall as they may get before they scroll: the pile stays in sight. */ most: number };
  /** A side seat of the table's: at its own place lying down, over the pile upright. */
  seat: { at: Rect; nameLine: SeatLine; markLine: SeatLine };
  keys: { play: Rect; pass: Rect };
}

export function stageLayout(window: { width: number; height: number }, insets: { top: number; bottom: number; left: number; right: number }): StageLayout {
  const table = tableLayout({ ...window, insets, reactions: false });
  const { width, height } = window;
  const k = table.scale;
  const lying = width > height;
  const { gioca: play, passa: pass } = table.buttons;
  const row = (n: number, size: HandCardSize) =>
    layoutHandRow({
      ids: Array.from({ length: n }, (_, i) => String(i)),
      size,
      roomW: table.frame.handRoomW,
      availW: table.handWindow.w,
      ceiling: table.handCeiling,
      raise: table.handRaise,
    });
  // Where the table scrolls a hand wider than its window, a lesson draws it smaller still, so that every card is in sight; and all its hands are the widest one's size.
  const fullSize = handCardSize(k, true, false);
  const widest = row(WIDEST, fullSize);
  const size = handCardSize(k * (widest.size.scale / fullSize.scale) * Math.min(1, table.handWindow.w / widest.totalW), true, false);
  const drawn = (lying ? size.h : table.handCardH) / CARD_H(1);
  const cardH = CARD_H(drawn);
  const cardW = CARD_W(drawn);
  const fan = (n: number) => row(n, size);
  const floor = height - table.tableBox.bottom - table.handRaise;
  const span = width - table.tableBox.left - table.tableBox.right;
  const rowsFoot = Math.min(play.y, pass.y) - OVER_KEYS * k;
  const rows = (n: number): Held[] => {
    const deep = n > ROW.most ? 2 : 1;
    const most = Math.ceil(n / deep);
    return Array.from({ length: n }, (_, i) => {
      const row = Math.floor(i / most);
      const across = Math.min(most, n - row * most);
      const step = Math.min(cardW + APART * k, across > 1 ? (span - cardW) / (across - 1) : 0);
      return { x: (width - cardW - step * (across - 1)) / 2 + step * (i % most), y: rowsFoot - cardH - (deep - 1 - row) * cardH * ROW.shown, rot: 0 };
    });
  };
  const held = (n: number): Held[] => {
    const { cards, left: from } = fan(n);
    return cards.map(({ left, bottom, shift, rot }) => ({ x: table.handWindow.x + table.handWindow.w / 2 + from + left + shift, y: floor - bottom - cardH, rot }));
  };
  const headerFoot = table.corners.menu.y + table.corners.menu.h;
  const bottom = rowsFoot - cardH * (1 + ROW.shown) - LIFT * k;
  const wordsW = Math.min(lying ? table.rim.w - 2 * (table.frame.pad + APART * k) - CORNER * Math.max(CORNER_LEAST, k - 1) : span, WORDS_W * k);
  const room = bottom - (WORDS_H + APART / 2) * Math.max(1, k) - headerFoot - APART * k;
  const u = table.furniture;
  const disc = seatDisc(k, "left");
  const upright = { x: (width - disc) / 2, y: headerFoot + HAT * u, w: disc, h: disc };
  const middle = upright.y + disc / 2;
  const line = (at: number): SeatLine => ({ left: table.tableBox.left, right: width - table.tableBox.right, centre: width / 2, y: middle + at * u });
  const lines = seatLines(table, "left");
  const seat = lying
    ? { at: table.seats.left, nameLine: lines.name, markLine: lines.mark }
    : { at: upright, nameLine: line(SEAT_LINE.side.name), markLine: line(SEAT_LINE.side.mark) };
  const cardOnFelt = CARD_H(k * pileScale(1));
  const pileH = lying ? cardOnFelt : Math.min(cardOnFelt, room / 2);
  const lower = Math.max(0, Math.min(LOWER * Math.max(1, k), Math.min(...held(WIDEST).map(({ y }) => y)) - fan(ROW.most).lift - table.anchors.pile.y - pileH / 2));
  const pile = lying ? { ...table.anchors.pile, y: table.anchors.pile.y + lower } : { x: width / 2, y: Math.max(seat.markLine.y + (SEAT_LINE.markH / 2 + APART) * u, table.anchors.pile.y - pileH) + pileH / 2 };
  const said = lying
    ? { foot: pile.y - pileH / 2 - APART * k, top: headerFoot + APART / 2 }
    : { foot: bottom, top: bottom - Math.max(WORDS_H * Math.max(1, k), (bottom - headerFoot - APART * k) * MOST) };
  return {
    lying,
    table,
    felt: {
      ...table,
      scale: (k * pileH) / cardOnFelt,
      anchors: { ...table.anchors, pile },
      seatPoint: (dir) => (dir === "left" ? { dx: seat.at.x + seat.at.w / 2 - pile.x, dy: seat.at.y + seat.at.h / 2 - pile.y } : { dx: 0, dy: 0 }),
    },
    k,
    header: { x: table.corners.menu.x, y: Math.max(HEADER_TOP, table.corners.menu.y), w: width - table.corners.menu.x - Math.max(insets.right, table.corners.menu.x) },
    hand: { drawn, cardW, cardH, lift: lying ? fan(ROW.most).lift : LIFT * k, places: lying ? held : rows },
    words: { x: (width - wordsW) / 2, w: wordsW, bottom: height - said.foot, most: said.foot - said.top },
    seat,
    keys: { play, pass },
  };
}
