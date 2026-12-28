// Every rect on the table, in window points: the places `tableLayout` decides and the table's views
// are set from, filled with what a state puts in them. What the property test and the browser spec
// hold the rendered table to; it adds no place or number of its own.
//
// JSX-free, runtime imports relative — docs/agents/checks.md, "Node's TypeScript loader".

import { CARD_H, CARD_W, handCardSize } from "./cardFaceModel.ts";
import { fieldSlots } from "./flightPose.ts";
import { fanCorners } from "./fanGeometry.ts";
import { layoutHandRow, risen } from "./handLayout.ts";
import { CLEAR, figureReach, KEY_RING, keyScale, risenBy, KEY_RING_REACH, KEY_SIDE, OVER_INSET, SEAT_COUNT, SEAT_RING, SEAT_SECONDS, SLAB_SIDE, type FlyDirection, type OpponentSide } from "./seatLayout.ts";
import type { Align } from "./flexAlign.ts";
import { sentencePlate, type NoticeContent, type NoticeLocale } from "./table/noticeWidth.ts";
import { besidePartner, marksSeat, roomBeside, seatMarkRow, seatNameRow, type SeatMarkState } from "./table/seatWords.ts";
import { pillAround, scorePillBox, type PillWords } from "./table/scorePillModel.ts";
import type { EdgeInsets } from "./tableFrame.ts";
import { pileScale, seatLines, tableLayout, watchedSeat, type Rect, type TableLayout } from "./tableLayout.ts";

export type { Rect };

export const RECT_NAMES = [
  "window",
  "menu",
  "reactions",
  "hudTurn",
  "slab",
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
  seats: Record<OpponentSide, { name: string; cards: number; badge?: SeatMarkState; partner?: boolean; /** On move: its hand is held up. */ onTurn?: boolean } | null>;
  hand: { cards: number; onTurn: boolean; faceDown: boolean };
  /** The viewer only watches: who sits where they look from, in PASSA's place beside the hand, which lies face down. No key stands on the table. */
  watched?: { name: string; badge?: SeatMarkState };
  /** Cards in the combination on top of the pile, 0 on an empty table; and the side it came from, toward which it lies turned. */
  pile: number;
  pileFrom?: FlyDirection;
  /** Why a move was refused is being said, in all the room it has. */
  refused?: boolean;
  /** What the exchange has its slab for. */
  exchange?: "pass" | "ask";
  chips: { /** The table's sentence, empty while it has none. */ turn: NoticeContent; /** Whether the slab of a vote or of a watcher stands in the sentence's place, and the name gives way to it alike. */ slab?: boolean; /** The score pill's words as measured, in points; left out, they fit its own width. */ score?: PillWords };
}

/** One card as drawn: its four corners, in order round the card. */
export type Card = readonly (readonly [number, number])[];

/** What the eye sees of the table: its keys without the room a finger has round them, but with the side they stand on, and every seat's figure, clock and prize. */
export const DRAWN_NAMES = [
  "menuKey", "reactionsKey", "score", "sentence", "slab", "refusal", "passaKey", "giocaKey", "giocaCount", "handCards", "pileCards",
  "figureTop", "figureLeft", "figureRight", "ringTop", "ringLeft", "ringRight", "secondsTop", "secondsLeft", "secondsRight",
  "heldTop", "heldLeft", "heldRight", "callTop", "callLeft", "callRight", "markTop", "markLeft", "markRight",
  "figureWatched", "ringWatched", "secondsWatched", "callWatched", "markWatched",
] as const;
export type DrawnName = (typeof DRAWN_NAMES)[number];

export interface TableRects {
  layout: TableLayout;
  drawn: Record<DrawnName, Rect | null>;
  /** The table's rim, which a side player and their words stand outside of. */
  rim: Rect;
  /** What the device leaves the table. */
  safe: Rect;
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
  const heard = state.chips.slab ? layout.voteCall : said.length > 0 ? layout.sentence : null;
  const plate = said.length > 0 ? sentencePlate(locale, u, said, "snapped", sentence.w) : null;
  const overcount: TableRects["overcount"] = {};
  const capped: TableRects["capped"] = {};
  if (plate) {
    overcount.hudTurn = plate.w - sentencePlate(locale, u, said, "linear", sentence.w).w;
    capped.hudTurn = sentencePlate(locale, u, said).w > sentence.w + EPS;
  }
  const pill = scorePillBox(0, pillAround(layout.pill, state.chips.score ?? {}));

  const fan = (dir: OpponentSide): Card[] => {
    const who = state.seats[dir];
    if (!who || who.cards === 0) return [];
    return fanCorners(layout.seatPoint(dir), dir, who.cards, layout.stands[dir], { lift: who.onTurn ? 1 : 0, low: who.badge?.kind === "passed" ? 1 : 0 }).map((card) => card.map(([x, y]): [number, number] => [anchors.pile.x + x, anchors.pile.y + y]));
  };
  const fans = { top: fan("top"), left: fan("left"), right: fan("right") };
  const named = (dir: OpponentSide, as: RectName): Rect | null => {
    const who = state.seats[dir];
    if (!who) return null;
    const room = seatLines(layout, dir, heard).name;
    const line = roomBeside(besidePartner(room, who.partner === true, scale), marksSeat(room, scale) ? who.badge ?? null : null, scale, locale);
    const { rect, need } = seatNameRow(line, who.name, who.cards || null, scale, locale);
    overcount[as] = rect.w - Math.min(seatNameRow(line, who.name, who.cards || null, scale, locale, 1, "linear").need, rect.w);
    capped[as] = need > rect.w + EPS;
    return rect;
  };
  const badged = (dir: OpponentSide, as: RectName, under: Rect | null): Rect | null => {
    const who = state.seats[dir];
    const line = seatLines(layout, dir, heard).mark;
    if (!who?.badge || !under || !marksSeat(line, scale)) return null;
    const { rect, need } = seatMarkRow(line, under, who.badge, scale, locale);
    overcount[as] = rect.w - Math.min(seatMarkRow(line, under, who.badge, scale, locale, 1, "linear").need, rect.w);
    capped[as] = need > rect.w + EPS;
    return rect;
  };

  const fieldW = CARD_W(scale * pileScale(state.pile));
  const fieldH = CARD_H(scale * pileScale(state.pile));
  const pileCards = (state.pile > 0 ? fieldSlots(state.pile, state.pileFrom ?? "bottom", fieldW, fieldH, frame.fieldRoomW).slots : []).map((at) => turned(anchors.pile.x + at.x, anchors.pile.y + at.y, fieldW, fieldH, at.rot));

  const row = layoutHandRow({
    ids: Array.from({ length: state.hand.cards }, (_, i) => String(i)),
    size: handCardSize(scale, state.hand.onTurn, state.hand.faceDown),
    roomW: frame.handRoomW,
    availW: layout.handWindow.w,
    ceiling: layout.handCeiling,
    raise: layout.handRaise,
  });
  const { size } = row;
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

  const reaches = (dir: OpponentSide, medal: Rect | null, onTurn = false) => {
    if (!medal) return { figure: null, ring: null, seconds: null };
    const [x, y, m] = [medal.x + medal.w / 2, medal.y + medal.h / 2, (keyScale(layout.stands[dir]) * medal.w) / layout.seats[dir].w];
    const [reach, out, k] = [figureReach(scale, dir, medal.w), SEAT_SECONDS.out * m, SEAT_SECONDS];
    const { dx, dy, s } = onTurn ? risenBy(layout.stands[dir], dir, layout.rises[dir], medal.w) : { dx: 0, dy: 0, s: 1 };
    const stood = (x0: number, y0: number, x1: number, y1: number) => box(x + dx + s * x0, y + dy + s * y0, s * (x1 - x0), s * (y1 - y0));
    const ring = medal.w / 2 + SEAT_RING * m;
    return {
      figure: stood(-reach.half, -reach.over, reach.half, reach.eyes),
      ring: stood(-ring, -ring, ring, ring),
      seconds: box(dir === "right" ? medal.x + medal.w + out - k.w * m : medal.x - out, y + k.low * medal.h - (k.h * m) / 2, k.w * m, k.h * m),
    };
  };
  const sits = (dir: OpponentSide) => reaches(dir, state.seats[dir] && layout.seats[dir], state.seats[dir]?.onTurn);
  const seen = { top: sits("top"), left: sits("left"), right: sits("right") };
  const own = state.watched && watchedSeat(layout);
  const beside = own && seatNameRow(roomBeside(own.line, state.watched!.badge ?? null, scale, locale), state.watched!.name, state.hand.cards, scale, locale).rect;
  const ownSeat = {
    ...reaches("left", own?.at ?? null),
    call: beside ?? null,
    mark: own && beside && state.watched!.badge ? seatMarkRow(own.line, beside, state.watched!.badge, scale, locale).rect : null,
  };
  /** A key as tall as its row in the middle of its touch box, on its side. */
  const key = (r: Rect | null) => r && box(r.x + (r.w - layout.topRow.h) / 2, r.y + (r.h - layout.topRow.h) / 2, layout.topRow.h, layout.topRow.h + SLAB_SIDE * u);

  const names = { top: named("top", "nameTop"), left: named("left", "nameLeft"), right: named("right", "nameRight") };
  const badges = { top: badged("top", "badgeTop", names.top), left: badged("left", "badgeLeft", names.left), right: badged("right", "badgeRight", names.right) };
  const spoken = plate && box(sentence.x + sentence.w - plate.w, sentence.y, plate.w, plate.h);
  const passed = state.exchange === undefined ? null : layout.exchangeSlab[state.exchange];
  /** A name's line from its partner's mark on, as tall as the count on it: a last card's is the larger. */
  const call = (dir: OpponentSide) => {
    const r = names[dir];
    const over = state.seats[dir]?.cards === 1 ? ((SEAT_COUNT.last.h - SEAT_COUNT.h) / 2) * u : 0;
    if (!r) return null;
    const from = dir === "top" && state.seats.top?.partner ? seatLines(layout, dir).name.left : r.x;
    return box(from, r.y - over, r.x + r.w - from, r.h + 2 * over);
  };
  const held = { top: span(fans.top.map(cover)), left: span(fans.left.map(cover)), right: span(fans.right.map(cover)) };
  const pile = span(pileCards.map(cover));
  const ringOut = (KEY_RING.off + KEY_RING.stroke / 2) * u;
  return {
    layout,
    drawn: {
      menuKey: key(corners.menu),
      reactionsKey: key(corners.reactions),
      score: box(pill.x, pill.y, pill.w, pill.h + SLAB_SIDE * u),
      sentence: spoken,
      slab: passed,
      refusal: state.refused && state.pile === 0 ? layout.refusal : null,
      passaKey: own ? null : { ...buttons.passa, h: buttons.passa.h + KEY_SIDE * u },
      giocaKey: own ? null : box(buttons.gioca.x - KEY_RING_REACH * u, buttons.gioca.y - KEY_RING_REACH * u, buttons.gioca.w + 2 * KEY_RING_REACH * u, buttons.gioca.h + KEY_SIDE * u + 2 * KEY_RING_REACH * u),
      giocaCount: own ? null : box(buttons.gioca.x + (buttons.gioca.w - SEAT_SECONDS.w * u) / 2, buttons.gioca.y - ringOut - (SEAT_SECONDS.h * u) / 2, SEAT_SECONDS.w * u, SEAT_SECONDS.h * u),
      handCards: hand,
      pileCards: pile,
      figureTop: seen.top.figure,
      figureLeft: seen.left.figure,
      figureRight: seen.right.figure,
      ringTop: seen.top.ring,
      ringLeft: seen.left.ring,
      ringRight: seen.right.ring,
      secondsTop: seen.top.seconds,
      secondsLeft: seen.left.seconds,
      secondsRight: seen.right.seconds,
      heldTop: held.top,
      heldLeft: held.left,
      heldRight: held.right,
      callTop: call("top"),
      callLeft: call("left"),
      callRight: call("right"),
      markTop: badges.top,
      markLeft: badges.left,
      markRight: badges.right,
      figureWatched: ownSeat.figure,
      ringWatched: ownSeat.ring,
      secondsWatched: ownSeat.seconds,
      callWatched: ownSeat.call,
      markWatched: ownSeat.mark,
    },
    rim: layout.rim,
    safe: box(insets.left, insets.top, width - insets.left - insets.right, height - insets.top - insets.bottom * OVER_INSET),
    rects: {
      window: box(0, 0, width, height),
      menu: corners.menu,
      reactions: corners.reactions,
      hudTurn: spoken,
      slab: passed,
      scorePill: box(pill.x, pill.y, pill.w, pill.h),
      seatTop: state.seats.top && layout.seats.top,
      seatLeft: state.seats.left && layout.seats.left,
      seatRight: state.seats.right && layout.seats.right,
      nameTop: names.top,
      nameLeft: names.left,
      nameRight: names.right,
      badgeTop: badges.top,
      badgeLeft: badges.left,
      badgeRight: badges.right,
      fanTop: held.top,
      fanLeft: held.left,
      fanRight: held.right,
      pile,
      handZone: handZone,
      passa: own ? null : buttons.passa,
      gioca: own ? null : buttons.gioca,
      hand,
    },
    cards: { fanTop: fans.top, fanLeft: fans.left, fanRight: fans.right, pile: pileCards },
    bleed: { hand: { bottom: row.crop + row.tiltOverhang + (row.scrollable ? 0 : row.tail) } },
    aligns: {
      hudTurn: "flex-end",
      nameTop: "flex-start",
      nameLeft: "center",
      nameRight: "center",
      badgeTop: "flex-start",
      badgeLeft: "center",
      badgeRight: "center",
    },
    overcount,
    capped,
  };
}

type Pair = readonly [RectName, RectName];

const SOLID: readonly RectName[] = [
  "menu",
  "reactions",
  "hudTurn",
  "slab",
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

/** Each hand is held up before its own seat's figure, and an exchanged card lies on its slab. */
const HELD_BEFORE: readonly Pair[] = [["slab", "pile"], ["seatTop", "fanTop"], ["seatLeft", "fanLeft"], ["seatRight", "fanRight"]];

/** What must hold on every table. Everything solid keeps clear of everything else solid but a hand and the figure holding it, a card and the slab it is passed on, and the hand zone only contains. */
export const TABLE_RULES: { inside: readonly RectName[]; apart: readonly Pair[] } = {
  inside: RECT_NAMES.filter((name) => name !== "window"),
  apart: pairs(SOLID).filter(([a, b]) => !HELD_BEFORE.some(([seat, fan]) => a === seat && b === fan)),
};

/** What is one player's stands together, but their words stand clear of it and their hand below their eyes; and what is one key's. */
const TOGETHER: readonly (readonly DrawnName[])[] = [
  ["figureTop", "ringTop", "secondsTop"],
  ["heldTop", "ringTop", "secondsTop"],
  ["figureLeft", "ringLeft", "secondsLeft"],
  ["heldLeft", "ringLeft", "secondsLeft"],
  ["figureRight", "ringRight", "secondsRight"],
  ["heldRight", "ringRight", "secondsRight"],
  ["figureWatched", "ringWatched", "secondsWatched"],
  ["giocaKey", "giocaCount"],
  ["slab", "pileCards"],
];
/** A player's hand may come right up to their own eyes, and their words read as one line, or as two; a watched one's stand right under them. */
const NEAR: readonly (readonly DrawnName[])[] = [["figureTop", "heldTop"], ["figureLeft", "heldLeft"], ["figureRight", "heldRight"], ["callTop", "markTop"], ["callLeft", "markLeft"], ["callRight", "markRight"], ["figureWatched", "ringWatched", "secondsWatched", "callWatched", "markWatched"]];
const SIDES: readonly DrawnName[] = ["figureLeft", "ringLeft", "secondsLeft", "heldLeft", "callLeft", "markLeft", "figureRight", "ringRight", "secondsRight", "heldRight", "callRight", "markRight"];

const apart = (a: Rect, b: Rect) => Math.max(b.x - a.x - a.w, a.x - b.x - b.w, b.y - a.y - a.h, a.y - b.y - b.h);

/** Every two things the eye sees that stand nearer than `CLEAR` has them, with how near, in words; empty on a table where each is seen whole. `where` names the drawn boxes, the solver's or the browser's. */
export function crowded({ drawn, rim, safe }: Pick<TableRects, "rim" | "safe"> & { drawn: Partial<Record<DrawnName, Rect | null>> }): string[] {
  const out: string[] = [];
  const seen = DRAWN_NAMES.flatMap((name) => (drawn[name] ? [{ name, r: drawn[name] }] : []));
  const said = (what: string, by: number) => out.push(`${what} by ${by.toFixed(1)}`);
  seen.forEach(({ name: a, r }, i) => {
    const edges = [r.x - safe.x, safe.x + safe.w - r.x - r.w, r.y - safe.y, ...(a === "handCards" ? [] : [safe.y + safe.h - r.y - r.h])];
    if (Math.min(...edges) < CLEAR.edge - EPS) said(`${a} is off the edge`, Math.min(...edges));
    if (SIDES.includes(a)) {
      const off = Math.max(rim.x - r.x - r.w, r.x - rim.x - rim.w);
      if (off < CLEAR.apart - EPS) said(`${a} is off the rim`, off);
    }
    for (const { name: b, r: s } of seen.slice(i + 1)) {
      const both = (group: readonly DrawnName[]) => group.includes(a) && group.includes(b);
      if (TOGETHER.some(both)) continue;
      const least = NEAR.some(both) ? 0 : CLEAR.apart;
      if (apart(r, s) < least - EPS) said(`${a} is off ${b}`, apart(r, s));
    }
  });
  return out;
}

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
export function brokenRules(table: Pick<TableRects, "rects" | "bleed"> & Partial<Pick<TableRects, "cards">>): string[] {
  const { rects, bleed, cards = {} } = table;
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
  for (const [a, b] of TABLE_RULES.apart) {
    const [ra, rb] = [rects[a], rects[b]];
    if (!ra || !rb || !intersects(ra, rb)) continue;
    const [ca, cb] = [cards[a] ?? [asCard(ra)], cards[b] ?? [asCard(rb)]];
    if (ca.some((x) => cb.some((y) => cardsTouch(x, y)))) out.push(`${a} overlaps ${b}`);
  }
  return out;
}
