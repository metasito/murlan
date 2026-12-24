// Every rect on the table, in window points: the places `tableLayout` decides and the table's views
// are set from, filled with what a state puts in them. What the property test and the browser spec
// hold the rendered table to; it adds no place or number of its own.
//
// JSX-free, runtime imports relative — docs/agents/checks.md, "Node's TypeScript loader".

import { CARD_H, CARD_W, FIELD_SCALE, handCardSize } from "./cardFaceModel.ts";
import { fieldSlots } from "./flightPose.ts";
import { fanCorners, REST } from "./fanGeometry.ts";
import { layoutHandRow, risen } from "./handLayout.ts";
import type { FlyDirection, OpponentSide } from "./seatLayout.ts";
import type { Align } from "./flexAlign.ts";
import { noticeWidth, sentencePlate, type NoticeContent, type NoticeLocale } from "./table/noticeWidth.ts";
import { noticeBox } from "./table/noticeModel.ts";
import { roomBeside, seatMarkRow, seatNameRow, type SeatMarkState } from "./table/seatWords.ts";
import { pillAround, scorePillBox, type PillWords } from "./table/scorePillModel.ts";
import type { EdgeInsets } from "./tableFrame.ts";
import { seatLines, tableLayout, type Rect, type TableLayout } from "./tableLayout.ts";

export type { Rect };

export const RECT_NAMES = [
  "window",
  "menu",
  "reactions",
  "hudTurn",
  "pileNote",
  "scorePill",
  "seatTop",
  "seatLeft",
  "seatRight",
  "nameTop",
  "nameLeft",
  "nameRight",
  "badgeTop",
  "badgeLeft",
  "badgeRight",
  "fanTop",
  "fanLeft",
  "fanRight",
  "pile",
  "handZone",
  "passa",
  "gioca",
  "hand",
] as const;
export type RectName = (typeof RECT_NAMES)[number];

export interface TableState {
  /** Who sits each side and the cards they hold, 0 once they have gone out; null for a side no one sits. */
  seats: Record<OpponentSide, { name: string; cards: number; badge?: SeatMarkState } | null>;
  hand: { cards: number; onTurn: boolean; faceDown: boolean };
  /** Cards in the combination on top of the pile, 0 on an empty table; and the side it came from, toward which it lies turned. */
  pile: number;
  pileFrom?: FlyDirection;
  chips: { /** The table's sentence, empty while it has none. */ turn: NoticeContent; /** The exchange's note under the pile, while it has one. */ note?: NoticeContent; /** The score pill's words as measured, in points; left out, they fit its own width. */ score?: PillWords };
}

/** One card as drawn: its four corners, in order round the card. */
export type Card = readonly (readonly [number, number])[];

export interface TableRects {
  layout: TableLayout;
  rects: Record<RectName, Rect | null>;
  /** The cards inside a fan's or the pile's rect, which are what may not touch: the rect's corners beside a turned card are bare felt. */
  cards: Partial<Record<RectName, readonly Card[]>>;
  /** How far past the window a rect is drawn on purpose: the hand's crop, tilt and hidden foot. */
  bleed: Partial<Record<RectName, { bottom: number }>>;
  /** Where a rect sized by priced words holds the words drawn in it, which may run narrower than the price. */
  aligns: Partial<Record<RectName, Align>>;
  /** How much wider than its words, as they read now, at linear advances such a rect is priced: what snapping each glyph to a pixel may add, and a counted run's headroom up to its widest digits. */
  overcount: Partial<Record<RectName, number>>;
  /** A rect the table holds to its room, narrower than its words need. */
  capped: Partial<Record<RectName, boolean>>;
  /** A rect whose words must stay whole and are drawn cut at its room: a pill of catalogue words alone, which a name or a clock does not bound. */
  cut: Partial<Record<RectName, boolean>>;
}

/** That an exchange goes one way is no use cut: a name may be, a sentence of the catalogue may not. */
const cantGiveBack = (turn: NoticeContent) =>
  turn.some((part) => "runs" in part && part.runs.some((r) => r.run.startsWith("text:exchange.chipOneWay")));

/** The share of its lines a sentence can count on once its words have wrapped. */
const WRAPPED_SHARE = 0.8;
function sentenceCut(locale: NoticeLocale, scale: number, content: NoticeContent, room: number): boolean {
  const words = content.filter((part) => "runs" in part);
  const bare = noticeWidth("turn", locale, scale, []);
  return noticeWidth("turn", locale, scale, words) - bare > (room - bare) * noticeBox("turn", scale, room).lines * WRAPPED_SHARE;
}

const box = (x: number, y: number, w: number, h: number): Rect => ({ x, y, w, h });

/** A `w`×`h` card turned `rot` degrees about its centre. */
function turned(cx: number, cy: number, w: number, h: number, rot: number): Card {
  const r = (rot * Math.PI) / 180;
  const [c, s] = [Math.cos(r), Math.sin(r)];
  return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([sx, sy]) => [cx + (sx * w * c - sy * h * s) / 2, cy + (sx * w * s + sy * h * c) / 2] as const);
}

function cover(card: Card): Rect {
  const xs = card.map((p) => p[0]);
  const ys = card.map((p) => p[1]);
  return box(Math.min(...xs), Math.min(...ys), Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
}

function span(rects: readonly Rect[]): Rect | null {
  if (rects.length === 0) return null;
  const x0 = Math.min(...rects.map((r) => r.x));
  const y0 = Math.min(...rects.map((r) => r.y));
  return box(x0, y0, Math.max(...rects.map((r) => r.x + r.w)) - x0, Math.max(...rects.map((r) => r.y + r.h)) - y0);
}

export function tableRects(input: {
  width: number;
  height: number;
  insets: EdgeInsets;
  locale: NoticeLocale;
  state: TableState;
  playOnLeft?: boolean;
  /** Whether the table has its reactions key, as one played online has. */
  reactions?: boolean;
}): TableRects {
  const { width, height, insets, locale, state, playOnLeft, reactions } = input;
  const layout = tableLayout({ width, height, insets, playOnLeft, reactions });
  const { scale, frame, anchors, furniture: u, corners, handZone, buttons } = layout;

  const { sentence } = layout;
  const said = state.chips.turn;
  const plate = said.length > 0 ? sentencePlate(locale, u, said, "snapped", sentence.w) : null;
  const overcount: TableRects["overcount"] = {};
  const capped: TableRects["capped"] = {};
  if (plate) {
    overcount.hudTurn = plate.w - sentencePlate(locale, u, said, "linear", sentence.w).w;
    capped.hudTurn = sentencePlate(locale, u, said).w > sentence.w + EPS;
  }
  const note = state.chips.note;
  const noteRoom = layout.pileNote.room;
  const noteW = note ? noticeWidth("pileNote", locale, scale, note, "snapped", noteRoom) : 0;
  if (note) {
    overcount.pileNote = noteW - noticeWidth("pileNote", locale, scale, note, "linear", noteRoom);
    capped.pileNote = noticeWidth("pileNote", locale, scale, note) > noteRoom + EPS;
  }
  const whole = (content: NoticeContent) => content.every((part) => !("runtime" in part));
  const cut: TableRects["cut"] = {
    pileNote: note !== undefined && whole(note) && capped.pileNote,
    hudTurn: cantGiveBack(said) && sentenceCut(locale, u, said, sentence.w),
  };
  const pill = scorePillBox(0, pillAround(layout.pill, state.chips.score ?? {}));

  const fan = (dir: OpponentSide): Card[] => {
    const who = state.seats[dir];
    if (!who || who.cards === 0) return [];
    return fanCorners(layout.seatPoint(dir), dir, who.cards, scale, { ...REST, low: who.badge?.kind === "passed" ? 1 : 0 }).map((card) => card.map(([x, y]): [number, number] => [anchors.pile.x + x, anchors.pile.y + y]));
  };
  const fans = { top: fan("top"), left: fan("left"), right: fan("right") };
  const named = (dir: OpponentSide, as: RectName): Rect | null => {
    const who = state.seats[dir];
    if (!who) return null;
    const line = roomBeside(seatLines(layout, dir).name, who.name, who.badge ?? null, scale, locale);
    const { rect, need } = seatNameRow(line, who.name, who.cards || null, scale, locale);
    overcount[as] = rect.w - Math.min(seatNameRow(line, who.name, who.cards || null, scale, locale, 1, "linear").need, rect.w);
    capped[as] = need > rect.w + EPS;
    return rect;
  };
  const badged = (dir: OpponentSide, as: RectName, under: Rect | null): Rect | null => {
    const who = state.seats[dir];
    if (!who?.badge || !under) return null;
    const line = seatLines(layout, dir).mark;
    const { rect, need } = seatMarkRow(line, under, who.name, who.badge, scale, locale);
    overcount[as] = rect.w - Math.min(seatMarkRow(line, under, who.name, who.badge, scale, locale, 1, "linear").need, rect.w);
    capped[as] = need > rect.w + EPS;
    return rect;
  };

  const fieldW = CARD_W(scale * FIELD_SCALE);
  const fieldH = CARD_H(scale * FIELD_SCALE);
  const pileCards = (state.pile > 0 ? fieldSlots(state.pile, state.pileFrom ?? "bottom", fieldW, fieldH, frame.fieldRoomW).slots : []).map((at) => turned(anchors.pile.x + at.x, anchors.pile.y + at.y, fieldW, fieldH, at.rot));

  const size = handCardSize(scale, state.hand.onTurn, state.hand.faceDown);
  const row = layoutHandRow({
    ids: Array.from({ length: state.hand.cards }, (_, i) => String(i)),
    size,
    roomW: frame.handRoomW,
    availW: layout.handWindow.w,
    ceiling: layout.handCeiling,
    raise: layout.handRaise,
  });
  const rowLeft = anchors.bottom.x + row.left;
  const rowTop = anchors.bottom.y + row.base - row.visibleH;
  let hand: Rect | null = null;
  if (row.cards.length > 0) {
    const drawn = span(
      row.cards.map((c) => {
        const tail = risen(-row.tail / 2, c.rot);
        return cover(turned(rowLeft + c.left + c.shift + size.w / 2 + tail.dx, rowTop + row.visibleH - c.bottom - size.h / 2 + tail.dy, size.w, size.h + row.tail, c.rot));
      })
    )!;
    if (row.scrollable) {
      const x0 = Math.max(drawn.x, layout.handWindow.x);
      const y0 = Math.max(drawn.y, rowTop - row.topClearance);
      const x1 = Math.min(drawn.x + drawn.w, layout.handWindow.x + layout.handWindow.w);
      const y1 = Math.min(drawn.y + drawn.h, rowTop + row.visibleH + row.crop + row.tiltOverhang);
      hand = box(x0, y0, x1 - x0, y1 - y0);
    } else hand = drawn;
  }

  const names = { top: named("top", "nameTop"), left: named("left", "nameLeft"), right: named("right", "nameRight") };
  return {
    layout,
    rects: {
      window: box(0, 0, width, height),
      menu: corners.menu,
      reactions: corners.reactions,
      hudTurn: plate && box(sentence.x + sentence.w - plate.w, sentence.y, plate.w, plate.h),
      pileNote: note ? box(layout.pileNote.centreX - noteW / 2, layout.pileNote.top, noteW, layout.pileNote.h) : null,
      scorePill: box(pill.x, pill.y, pill.w, pill.h),
      seatTop: state.seats.top && layout.seats.top,
      seatLeft: state.seats.left && layout.seats.left,
      seatRight: state.seats.right && layout.seats.right,
      nameTop: names.top,
      nameLeft: names.left,
      nameRight: names.right,
      badgeTop: badged("top", "badgeTop", names.top),
      badgeLeft: badged("left", "badgeLeft", names.left),
      badgeRight: badged("right", "badgeRight", names.right),
      fanTop: span(fans.top.map(cover)),
      fanLeft: span(fans.left.map(cover)),
      fanRight: span(fans.right.map(cover)),
      pile: span(pileCards.map(cover)),
      handZone: handZone,
      passa: buttons.passa,
      gioca: buttons.gioca,
      hand,
    },
    cards: { fanTop: fans.top, fanLeft: fans.left, fanRight: fans.right, pile: pileCards },
    bleed: { hand: { bottom: row.crop + row.tiltOverhang + (row.scrollable ? 0 : row.tail) } },
    aligns: {
      hudTurn: "flex-end",
      pileNote: "center",
      nameTop: "flex-start",
      nameLeft: "center",
      nameRight: "center",
      badgeTop: "flex-start",
      badgeLeft: "center",
      badgeRight: "center",
    },
    overcount,
    capped,
    cut,
  };
}

type Pair = readonly [RectName, RectName];

const SOLID: readonly RectName[] = [
  "menu",
  "reactions",
  "hudTurn",
  "pileNote",
  "scorePill",
  "seatTop",
  "seatLeft",
  "seatRight",
  "nameTop",
  "nameLeft",
  "nameRight",
  "badgeTop",
  "badgeLeft",
  "badgeRight",
  "fanTop",
  "fanLeft",
  "fanRight",
  "pile",
  "passa",
  "gioca",
  "hand",
];

const pairs = (names: readonly RectName[]): Pair[] =>
  names.flatMap((a, i) => names.slice(i + 1).map((b): Pair => [a, b]));

/** Each hand is held up before its own seat's figure. */
const HELD_BEFORE: readonly Pair[] = [["seatTop", "fanTop"], ["seatLeft", "fanLeft"], ["seatRight", "fanRight"]];

/** What must hold on every table. Everything solid keeps clear of everything else solid but a hand and the figure holding it, and the hand zone only contains. */
export const TABLE_RULES: { inside: readonly RectName[]; apart: readonly Pair[] } = {
  inside: RECT_NAMES.filter((name) => name !== "window"),
  apart: pairs(SOLID).filter(([a, b]) => !HELD_BEFORE.some(([seat, fan]) => a === seat && b === fan)),
};

/** Float noise, far under a device pixel; neither side of a rule is moved by it. */
const EPS = 1e-6;

export function intersects(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.w - EPS && b.x < a.x + a.w - EPS && a.y < b.y + b.h - EPS && b.y < a.y + a.h - EPS;
}

/** Two convex cards touch unless an edge of one has the other wholly on its far side. */
export function cardsTouch(a: Card, b: Card): boolean {
  for (const poly of [a, b])
    for (let i = 0; i < poly.length; i++) {
      const [x0, y0] = poly[i];
      const [x1, y1] = poly[(i + 1) % poly.length];
      const along = ([x, y]: readonly [number, number]) => (x - x0) * (y1 - y0) - (y - y0) * (x1 - x0);
      const [sa, sb] = [a.map(along), b.map(along)];
      if (Math.max(...sa) <= Math.min(...sb) + EPS || Math.max(...sb) <= Math.min(...sa) + EPS) return false;
    }
  return true;
}

const asCard = (r: Rect): Card => turned(r.x + r.w / 2, r.y + r.h / 2, r.w, r.h, 0);

/** The rules a table breaks, each in words; empty when it keeps them all. */
export function brokenRules(table: Pick<TableRects, "rects" | "bleed"> & Partial<Pick<TableRects, "cards" | "cut">>): string[] {
  const { rects, bleed, cards = {}, cut = {} } = table;
  const out: string[] = [];
  const win = rects.window!;
  for (const name of TABLE_RULES.inside) {
    const r = rects[name];
    if (!r) continue;
    const slack = bleed[name]?.bottom ?? 0;
    if (![r.x, r.y, r.w, r.h].every(Number.isFinite) || r.w <= 0 || r.h <= 0) out.push(`${name} is not a rect`);
    else if (r.x < win.x - EPS || r.y < win.y - EPS || r.x + r.w > win.x + win.w + EPS || r.y + r.h > win.y + win.h + slack + EPS) {
      out.push(`${name} leaves the window`);
    }
  }
  for (const name of Object.keys(cut) as RectName[]) if (cut[name]) out.push(`${name} cuts its words`);
  for (const [a, b] of TABLE_RULES.apart) {
    const [ra, rb] = [rects[a], rects[b]];
    if (!ra || !rb || !intersects(ra, rb)) continue;
    const [ca, cb] = [cards[a] ?? [asCard(ra)], cards[b] ?? [asCard(rb)]];
    if (ca.some((x) => cb.some((y) => cardsTouch(x, y)))) out.push(`${a} overlaps ${b}`);
  }
  return out;
}
