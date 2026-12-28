// Where everything on the table sits, decided once per window: the frame, the seats' points, the
// float, the bar, the corner keys, the hand zone and its buttons, the table's box and
// the score pill. The table's views are placed from these, and tableRects.ts reads the same.
//
// JSX-free, runtime imports relative — docs/agents/checks.md, "Node's TypeScript loader".

import type { Player } from "@/lib/game/gameEngine";
import { CARD_H, FIELD_SCALE, HAND_SCALE, HAND_SCALE_ON_TURN, handCardSize, tableScale, type HandCardSize } from "./cardFaceModel.ts";
import type { CardFrom } from "./flightPose.ts";
import { CHIP_H, CLEAR, actionBtnSize, figureReach, handRaise as raiseOver, handVisibleH, HAND_ZONE_H, KEY_RING_REACH, keyFoot, keyScale, OVER_INSET, SEAT_LINE, SEAT_SECONDS, seatDisc, scaleFor, seatRise, SIDE_SEAT_IN, TOP_SEAT_LEAST, SLAB_SIDE, topRowH, topRowTouch, type FlyDirection, type OpponentArrangement, type OpponentSide, type SeatLine } from "./seatLayout.ts";
import { drawnFanBounds } from "./fanGeometry.ts";
import { lapsKey, OWN_WORDS_OFF, ownWordsH } from "./phraseSet.ts";
import { chosenLift, layoutHandRow, type HandRow } from "./handLayout.ts";
import { roomCloth } from "./parts/roomCloth.ts";
import { matchBoardPlace, type MatchBoardPlace } from "./table/matchBoardModel.ts";
import { pillAnchorFor, type PillAnchor } from "./table/scorePillModel.ts";
import { CLOTH_SLAB, EXCHANGE_SLAB, lineHolds } from "./table/clothSlabModel.ts";
import { noticeBox, tableNoteRowH } from "./table/noticeModel.ts";
import { computeTableFrame, rimOf, sideColumnW, topBandHeight, topSeatEdge, topSeatY, type EdgeInsets, type TableFrame } from "./tableFrame.ts";

/** The pile's least height: `pile.tsx` draws its area at least this tall, and `pile` is placed at it. */
export const PILE_MIN_H = 80;

/** The least air between the pile's foot and a lifted hand card, at scale 1. */
export const PILE_HAND_GAP = 6;
/** What the table's sentence leaves the top seat of the head row: its name and count, and what became of it too where the row ends at the margin. */
const NAME_KEEPS = { beside: 100, marked: 165 };
/** What of that a call to vote takes, whose words are longer: with less they are cut. */
const VOTE_TAKES = 9;

/** The most cards of a play that lie as large as in the hand. */
const NEAR = 5;
/** What the cards of a play of `n` are drawn at on the cloth, over the table's own scale. */
export function pileScale(n: number): number {
  "worklet";
  return n <= NEAR ? HAND_SCALE_ON_TURN : FIELD_SCALE;
}
/** The air between the float and the highest card of the hand, at scale 1. */
const FLOAT_OVER_HAND = 3;
/** The turn's light, in points of the furniture: its size, and how far its middle stands off the side seat's, under the rim before the top one, or over the foot of the hand. */
const SEAT_LIGHT = { w: 460, h: 360, toCloth: 42, underRim: 9, up: 6 };
const HAND_LIGHT = { w: 680, h: 236, up: 54 };
const CLOTH_WORD_H = 39;
/** A grand play's word, in points of the furniture: as tall as its name's length lets it be. */
export const PLAY_WORD = { h: 50, w: 236 };
/** The least air under the top hand, in `CLEAR.apart`: a beaten play knocked aside turns into it. */
const UNDER_HAND = 1.45;
/** How low a side seat stands in its free height: 0 under the corner key, 1 on PASSA. */
const SIDE_SEAT_LOW = 0.64;
/** The top row's foot under the table's top line, in points of the furniture. */
const TOP_ROW_FOOT = 38;
/** The widest hand a table deals, which the pile stands high enough above for a chosen card to rise its whole lift (3 seats: 54 cards split three ways). */
export const WIDEST_DEAL = 18;

/** As high as any hand stands: the widest one, unless it is drawn smaller (`heldSize`) and one of fewer, larger cards stands higher. */
function highestReach(row: (cards: number) => HandRow, full: HandCardSize): number {
  let reach = 0;
  for (let cards = WIDEST_DEAL; cards > 0; cards--) {
    const drawn = row(cards);
    reach = Math.max(reach, drawn.reach);
    if (drawn.size.scale === full.scale) break;
  }
  return reach;
}

export interface Point { x: number; y: number }
export interface Rect { x: number; y: number; w: number; h: number }
export interface Delta { dx: number; dy: number }
type PlacedBox = "topBand" | "midBand" | "seatTop" | "seatLeft" | "seatRight" | "pile" | "handZone" | "handWindow" | "passa" | "gioca";
/** Along one axis a box spans its parent between two edges, or stands against its start or end edge at its own size. */
type Span = "stretch" | "start" | "end";
type Placed = { left: number; right: number } | { left: number; width: number } | { right: number; width: number };
type PlacedY = { top: number; bottom: number } | { top: number; height: number } | { bottom: number; height: number };

function placeIn(outer: Rect, inner: Rect, x: Span, y: Span): Placed & PlacedY {
  const left = inner.x - outer.x;
  const top = inner.y - outer.y;
  const right = outer.x + outer.w - (inner.x + inner.w);
  const bottom = outer.y + outer.h - (inner.y + inner.h);
  const across: Placed = x === "stretch" ? { left, right } : x === "start" ? { left, width: inner.w } : { right, width: inner.w };
  const down: PlacedY = y === "stretch" ? { top, bottom } : y === "start" ? { top, height: inner.h } : { bottom, height: inner.h };
  return { ...across, ...down };
}

/** What stands on the table: a round being played, a round's result, or the match board, which takes the keys away and covers the seats. */
export type TableStage = "play" | "result" | "board";

export interface WordPlace {
  centreX: number;
  y: number;
  h: number;
}

export interface TableLayout {
  scale: number;
  window: { width: number; height: number };
  frame: TableFrame;
  handCardH: number;
  handZoneH: number;
  /** How far the hand zone's floor stands over the screen's edge: clear of a home indicator. */
  handRaise: number;
  /** Each seat's point and the pile's centre, in window points: a ring's centre, or the hand zone's. */
  anchors: Record<FlyDirection | "pile", Point>;
  /** A seat's point from the pile: where its throw starts, a closed trick is swept, and a dealt card lands. */
  seatPoint(dir: FlyDirection): Delta;
  /** The float slot's top edge: `.floatchip`, above the hand row's floor. */
  floatTop: number;
  /** The keys' top as a distance from the window's bottom. */
  keysTop: number;
  /** Where a refused move says why with nothing on the pile: where the turn is called, clear of the chosen cards it leaves up. Over a play there is no room between the pile and the hand, and the key says it. */
  refusal: Rect;
  /** Bottom edge of the top row: the banner band's top, and the notification banner's in landscape. */
  chipsBottom: number;
  /** The banner band's sides, a pad inside the table's, as distances from the window's edges; its top is `chipsBottom`. */
  bannerBand: { left: number; right: number };
  /** The room a note no seat says stands in: over the pile's foot, a row of it whole once the round is over, and in the keys' row under the match board, which takes the keys away. */
  noteRoom: Record<TableStage, Rect>;
  /** Where a slab over the cloth stands (`ClothSlab`), centred on the pile, clear of every seat. */
  slab: Rect;
  /** The cloth between the pile's lowest card and the hand at its highest rest: what is said there covers neither. */
  underPile: Rect;
  /** The same for the exchange: while a card is passed on it, ending over the resting hand, which lifts that card `lift` over the pile's middle, and while one is chosen, clear of the chosen cards. */
  exchangeSlab: { pass: Rect; ask: Rect; lift: number };
  /** The middle of the box the table's contents lay out in. */
  tableCentre: Point;
  /** The scale of the table's furniture: its rim, seats, fans and top row (`keyScale`). */
  furniture: number;
  /** The rounded table the cloth covers, its rim included; it runs off the window's foot. */
  rim: Rect;
  /** Where the turn's light lies: between the seat on the move and its hand, or under the viewer's. */
  turnLight: Record<FlyDirection, Rect>;
  /** A grand play's word, stamped over the foot of its cards down to the hand at its highest rest: `h` is the most it takes. */
  playWord: WordPlace;
  /** Where the viewer is called to act, their turn or the card they give: with nothing on the pile, in its place, over every chosen card; else `under` it, where a chosen card reaches, so the words make way for one. */
  turnWord: { open: WordPlace; under: WordPlace };
  /** The row the menu key, the score and the reactions key are drawn in, margin to margin. */
  topRow: Rect;
  /** Where the table's sentences stand, against its right edge: the right end of the head row, beside the reactions key. The top seat's words keep clear of it while one does (`seatLines`). */
  sentence: Rect;
  /** The same place for the call to end a match, and for a line that needs it: it reaches further towards the top seat's name. */
  voteCall: Rect;
  /** The menu key's box at the top left, and the reactions key's at the top right where the table has one: drawn as tall as the row in the middle of a full touch target. */
  corners: { menu: Rect; reactions: Rect | null };
  /** The band across the table's head, the drawn cap's height: the top seat hangs centred from its top edge. */
  topBand: Rect;
  /** The band between the top band and the hand zone, the table's width: the side seats stand in it, the pile halfway down to the resting hand. */
  midBand: Rect;
  /** The scale each player across the table and the hand they hold are drawn at: the table's own, or less for the top one where the table is too low for it. */
  stands: Record<OpponentSide, number>;
  /** How much higher each figure stands while it is on move: none for the top one, whose hat is under the glass's edge. */
  rises: Record<OpponentSide, number>;
  /** Each seat's medal; its fan, name and marks are placed from it. */
  seats: Record<OpponentSide, Rect>;
  /** The middle band between the side seats' columns: the pile and every moment drawn over it centre in it. */
  pileBand: Rect;
  /**
   * The pile's box: the pile band's width at `PILE_MIN_H`, centred on the pile's anchor, and a
   * taller pile overflows it evenly. Not the band's height: a box reaching the hand, which rises
   * into the band, takes the hand into the pile's compositing layer and moves its antialiasing.
   */
  pile: Rect;
  /** The hand zone at its designed place, its row on its floor, its buttons on `keyFoot`. */
  handZone: Rect;
  /** The span the hand row is drawn in between PASSA and GIOCA, centred on the hand zone, over its padding: a row wider than it scrolls under it. */
  handWindow: Rect;
  /** How far above the hand window's floor a hand card may reach, lifted: the pile's foot, `PILE_HAND_GAP` short. The pile stands high enough for the whole lift unless the middle band is too short. */
  handCeiling: number;
  /**
   * The absolute boxes in their parents: the bands and the hand zone in the table box, the seat
   * slots and the pile in the middle band, the hand window and the buttons in the hand zone.
   * The browser rounds each length to a layout unit, so a box spanning its parent takes both edges
   * and a box of its own size takes that size and the one edge it stands against: any other form
   * lands a layout unit off and moves every glyph inside by it.
   */
  placed: Record<PlacedBox, Placed & PlacedY>;
  /** PASSA and GIOCA, in the hand zone at its designed place: GIOCA on the right, or on the left under `playOnLeft`. */
  buttons: { passa: Rect; gioca: Rect };
  /**
   * The table overlay's box, as distances from each window edge. Its bottom is the table's own
   * edge, not the felt's: the hand runs to it and past it, which is what buys the table the height
   * above. `surplus` is zero on every phone, and taken off both ends of a window taller than the
   * scale cap so the drawn table stays centred rather than growing one gap.
   */
  tableBox: { left: number; top: number; right: number; bottom: number };
  pill: PillAnchor;
  /** Where the match's end stands, in its room. */
  matchBoard: MatchBoardPlace;
  /** The room the open standings have: to the top seat and its hand, down to the pile; `pill.openLeft` is the other side. */
  standings: { right: number; foot: number };
}

/**
 * The bands are the drawn cap's (`topBandHeight`), never a count's, so no seat moves as a hand
 * shrinks. docs/adr/0002-a-play-leaves-the-seat-it-was-thrown-from.md §1.
 */
export function tableLayout(i: { width: number; height: number; insets: EdgeInsets; playOnLeft?: boolean; reactions?: boolean; margin?: number }): TableLayout {
  const { width, height, playOnLeft = false, reactions = false } = i;
  const scale = tableScale(i);
  const frame = computeTableFrame({ ...i, scale });
  const handCardH = CARD_H(scale * HAND_SCALE);
  const handZoneH = HAND_ZONE_H(handCardH);
  const u = keyScale(scale);
  const tableFloor = height - frame.surplus;
  const raise = raiseOver(frame.bottomPad);
  const handFloor = tableFloor - raise;
  const tableW = width - frame.tableLeft - frame.tableRight;
  const x = frame.tableLeft + tableW / 2;
  const handZone = { x: frame.tableLeft, y: handFloor - handZoneH, w: tableW, h: handZoneH };
  const handWindow = { x: x - frame.handAvailW / 2, y: handZone.y, w: frame.handAvailW, h: handZone.h };
  const lifted = handCardSize(scale, true, false);
  const handReach = highestReach((cards) => layoutHandRow({ ids: Array.from({ length: cards }, (_, i) => String(i)), size: lifted, roomW: frame.handRoomW, availW: handWindow.w, ceiling: Infinity }), lifted);
  const pileHalfH = CARD_H(scale * pileScale(1)) / 2;
  const handGap = PILE_HAND_GAP * scale;
  const chosenTop = handFloor - handReach - chosenLift(lifted.h, Infinity);
  const liftClear = chosenTop - handGap - pileHalfH;
  const passedHalfH = CARD_H(scale * FIELD_SCALE) / 2;
  const passedFoot = handFloor - handReach - CLEAR.apart;
  // As large as the side seats, but no larger than leaves its hand clear of the pile, and of a card passed on its slab.
  const underHand = Math.min(liftClear - pileHalfH - UNDER_HAND * CLEAR.apart, passedFoot - EXCHANGE_SLAB.foot * u - 2 * passedHalfH) - topSeatEdge(frame);
  const top = scaleFor(u * Math.max(TOP_SEAT_LEAST, Math.min(1, underHand / (figureReach(scale, "top").over + drawnFanBounds(scale).topReach))));
  const topH = topBandHeight(frame, top);
  const midTop = frame.tableTop + topH;
  const topBand = { x: frame.tableLeft, y: frame.tableTop, w: tableW, h: topH };
  const midBand = { x: frame.tableLeft, y: midTop, w: tableW, h: handFloor - midTop - handZoneH };
  const handTop = handFloor - handVisibleH(handCardH);
  const rim = rimOf(frame, width, height, scale, top);
  const halfway = (midTop + handTop) / 2;
  const highest = midTop + Math.max(PILE_MIN_H, 2 * pileHalfH) / 2;
  // Even air over the pile and under it, as far as a chosen card's whole rise leaves it.
  const even = Math.min((midTop + handFloor - handReach) / 2, liftClear);
  const pileY = Math.max(highest, Math.min(halfway, liftClear), even);
  const btn = actionBtnSize(scale);
  const btnY = tableFloor - keyFoot(frame.bottomPad, scale) - btn;
  const { topW, topReach } = drawnFanBounds(top);
  const seatFoot = (SEAT_LINE.side.mark + SEAT_LINE.markH / 2) * u;
  const row = topRowH(u);
  const touch = topRowTouch(u);
  const topRow = { x: frame.tableLeft, y: Math.max(frame.topPad + frame.surplus + CLEAR.edge, frame.tableTop + TOP_ROW_FOOT * u - row), w: tableW, h: row };
  const rowFoot = topRow.y + row;
  // Lower than halfway between the corner key and PASSA or GIOCA, but high enough for what stands between its words and the key: the count, and what the viewer says. Where that is too little, the key above keeps its air.
  const figure = figureReach(scale, "left");
  const [free, end] = [rowFoot + SLAB_SIDE * u, btnY - KEY_RING_REACH * u];
  const between = free + figure.over + SIDE_SEAT_LOW * (end - seatFoot - free - figure.over);
  const overKey = Math.min(end - (SEAT_SECONDS.h / 2) * u - CLEAR.apart, btnY + lapsKey(scale) - ownWordsH(scale) - OWN_WORDS_OFF.over) - seatFoot;
  const sideY = Math.max(free + CLEAR.apart + figure.over, Math.min(between, overKey));
  const sideColumn = sideColumnW(scale);
  const pileBand = { x: frame.tableLeft + sideColumn, y: midTop, w: tableW - 2 * sideColumn, h: 2 * (pileY - midTop) };
  const tableBox = { left: frame.tableLeft, top: frame.tableTop, right: frame.tableRight, bottom: frame.surplus };
  const table = { x: tableBox.left, y: tableBox.top, w: width - tableBox.left - tableBox.right, h: height - tableBox.top - tableBox.bottom };
  const chipsBottom = rowFoot + frame.pad;
  const { keyW } = frame;
  const leftBtn = { x: frame.keyIn, y: btnY, w: keyW, h: btn };
  const rightBtn = { x: width - frame.keyIn - keyW, y: btnY, w: keyW, h: btn };
  const [passa, gioca] = playOnLeft ? [rightBtn, leftBtn] : [leftBtn, rightBtn];
  const [passaSide, giocaSide]: Span[] = playOnLeft ? ["end", "start"] : ["start", "end"];
  const anchors: Record<FlyDirection | "pile", Point> = {
    pile: { x, y: pileY },
    top: { x, y: topSeatY(frame, top) },
    bottom: { x, y: handFloor - handZoneH / 2 },
    left: { x: frame.tableLeft + SIDE_SEAT_IN * u, y: sideY },
    right: { x: width - frame.tableRight - SIDE_SEAT_IN * u, y: sideY },
  };
  const pile = { x: pileBand.x, y: pileY - PILE_MIN_H / 2, w: pileBand.w, h: PILE_MIN_H };
  const pileFoot = pileY + pileHalfH + handGap;
  const rise = Math.max(0, Math.min(seatRise(scale), sideY - figure.over - free - CLEAR.apart));
  const rises = { top: 0, left: rise, right: rise };
  const stands = { top, left: scale, right: scale };
  const medal = (dir: OpponentSide): Rect => {
    const d = seatDisc(stands[dir]);
    return { x: anchors[dir].x - d / 2, y: anchors[dir].y - d / 2, w: d, h: d };
  };
  const seats = { top: medal("top"), left: medal("left"), right: medal("right") };
  const cornerY = topRow.y - (touch - row) / 2;
  // On either side of the top seat's hand, as far as the hat of the seat beside it.
  const topHalf = Math.max(seats.top.w, topW) / 2 + frame.pad;
  const beside = { from: anchors.left.x + figure.half + frame.pad, to: x - topHalf };
  const pill = pillAnchorFor({ left: frame.rail, openLeft: beside.from, top: topRow.y, centreX: x, room: seats.top.x - SEAT_SECONDS.out * u - CLEAR.apart - frame.rail }, u);
  const headLeft = x + SEAT_LINE.top.x * keyScale(top);
  const headRight = reactions ? width - frame.tableRight - (touch + row) / 2 - SEAT_LINE.top.toKey * u : width - frame.tableRight;
  const sentenceX = headLeft + (reactions ? NAME_KEEPS.beside : NAME_KEEPS.marked) * u;
  const sentenceH = noticeBox("turn", u, headRight - sentenceX).height ?? 0;
  const sentence = { x: sentenceX, y: topRow.y + (row - sentenceH) / 2, w: headRight - sentenceX, h: sentenceH };
  const voteCall = { ...sentence, x: sentenceX - VOTE_TAKES * u, w: sentence.w + VOTE_TAKES * u };
  const fansApart = Math.min(anchors.pile.x - frame.tableLeft - sideColumn, width - frame.tableRight - sideColumn - anchors.pile.x) - frame.pad;
  const slabW = Math.min(CLOTH_SLAB.w * u, 2 * fansApart);
  const slab = { x: anchors.pile.x - slabW / 2, y: pileBand.y, w: slabW, h: pileBand.h };
  const onCloth = { x: rim.x + frame.pad, w: rim.w - 2 * frame.pad };
  const strip = { x: frame.tableLeft + frame.pad, w: tableW - 2 * frame.pad };
  const noteH = Math.ceil(tableNoteRowH(scale));
  const noteTop = Math.min(pileFoot, handZone.y - noteH);
  const noteRoom = {
    // Where the two are too near for a row, it laps the resting hand rather than the play.
    play: { ...onCloth, y: pileFoot, h: Math.max(noteH, handZone.y - pileFoot) },
    result: { ...onCloth, y: noteTop, h: handZone.y - noteTop },
    board: { ...strip, y: gioca.y, h: gioca.h },
  };
  const lit = (at: Point, dx: number, dy: number, { w, h }: { w: number; h: number }): Rect => ({ x: at.x + (dx - w / 2) * u, y: at.y + (dy - h / 2) * u, w: w * u, h: h * u });
  const refusedHalf = Math.min(pileY - anchors.top.y - topReach, chosenTop - pileY) - CLEAR.apart;
  const passed = { from: pileY - passedHalfH + EXCHANGE_SLAB.under * u, to: pileY + passedHalfH + EXCHANGE_SLAB.foot * u };
  const lift = Math.max(0, passed.to - passedFoot);
  const exchangeSlab = {
    lift,
    pass: { ...slab, y: passed.from - lift, h: passed.to - passed.from },
    ask: { ...slab, y: pileY - refusedHalf, h: 2 * refusedHalf },
  };
  const wordRoom = { y: pileY + pileHalfH, h: handFloor - handReach - pileY - pileHalfH };
  const wordH = Math.min(CLOTH_WORD_H * u, wordRoom.h);
  const underWord = { centreX: x, y: wordRoom.y + (wordRoom.h - wordH) / 2, h: wordH };
  const playWord = { centreX: x, y: wordRoom.y + wordRoom.h - PLAY_WORD.h * u, h: PLAY_WORD.h * u };
  const menuKey = { x: frame.tableLeft - (touch - row) / 2, y: cornerY, w: touch, h: touch };
  return {
    scale,
    window: { width, height },
    frame,
    handCardH,
    handZoneH,
    handRaise: raise,
    anchors,
    seatPoint: (dir) => ({ dx: anchors[dir].x - anchors.pile.x, dy: anchors[dir].y - anchors.pile.y }),
    floatTop: handFloor - handReach - FLOAT_OVER_HAND * scale - CHIP_H(scale),
    keysTop: height - gioca.y,
    refusal: { ...onCloth, y: pileY - refusedHalf, h: 2 * refusedHalf },
    chipsBottom,
    bannerBand: { left: frame.tableLeft + frame.pad, right: frame.tableRight + frame.pad },
    noteRoom,
    slab,
    underPile: { ...onCloth, ...wordRoom },
    exchangeSlab,
    tableCentre: { x: (frame.tableLeft + width - frame.tableRight) / 2, y: (frame.tableTop + height - frame.surplus) / 2 },
    furniture: u,
    stands,
    rises,
    rim,
    turnLight: {
      left: lit(anchors.left, SEAT_LIGHT.toCloth, -SEAT_LIGHT.up, SEAT_LIGHT),
      right: lit(anchors.right, -SEAT_LIGHT.toCloth, -SEAT_LIGHT.up, SEAT_LIGHT),
      top: lit({ x, y: rim.y }, 0, SEAT_LIGHT.underRim, SEAT_LIGHT),
      bottom: lit({ x, y: handFloor }, 0, -HAND_LIGHT.up, HAND_LIGHT),
    },
    playWord,
    turnWord: { open: { centreX: x, y: pileY - wordH / 2, h: wordH }, under: underWord },
    topRow,
    sentence,
    voteCall,
    corners: {
      menu: menuKey,
      reactions: reactions ? { x: width - frame.tableRight - (touch + row) / 2, y: cornerY, w: touch, h: touch } : null,
    },
    topBand,
    midBand,
    seats,
    pileBand,
    pile,
    handZone,
    handWindow,
    handCeiling: handFloor - pileFoot,
    placed: {
      topBand: placeIn(table, topBand, "stretch", "start"),
      midBand: placeIn(table, midBand, "stretch", "stretch"),
      seatTop: placeIn(topBand, seats.top, "start", "start"),
      seatLeft: placeIn(midBand, seats.left, "start", "start"),
      seatRight: placeIn(midBand, seats.right, "end", "start"),
      pile: placeIn(midBand, pile, "stretch", "start"),
      handZone: placeIn(table, handZone, "stretch", "stretch"),
      handWindow: placeIn(handZone, handWindow, "stretch", "stretch"),
      passa: placeIn(handZone, passa, passaSide, "end"),
      gioca: placeIn(handZone, gioca, giocaSide, "end"),
    },
    buttons: { passa, gioca },
    tableBox,
    pill,
    standings: { right: beside.to, foot: pileY - pileHalfH - frame.pad },
    matchBoard: matchBoardPlace({ x: frame.leftPad, y: frame.tableTop, w: width - frame.leftPad - frame.rightPad, h: height - frame.tableTop - frame.bottomPad }, menuKey, u, roomCloth(i)),
  };
}

/** Where a line in the table's place for sentences stands: no nearer the top seat's name than holds its words whole; null where nothing does. */
export const sentencePlace = ({ sentence, voteCall, furniture }: TableLayout, text: string): Rect | null => [sentence, voteCall].find(({ w }) => lineHolds(text, w, furniture)) ?? null;

/**
 * Where a seat's words stand: its name with its count, and what became of it, on the line under a side seat's name and beside the top seat's. A side seat's run from
 * the safe edge to its own hand; the top seat's from its medal to the reactions key, to the margin where there is none, or to what is said in the table's place for sentences.
 */
export function seatLines(layout: TableLayout, dir: OpponentSide, said: Rect | null = null): { name: SeatLine; mark: SeatLine } {
  const { anchors, corners, frame, furniture: u, stands, topRow, window } = layout;
  const at = anchors[dir];
  if (dir === "top") {
    const room = { left: at.x + SEAT_LINE.top.x * keyScale(stands.top), right: said ? said.x - CLEAR.apart : corners.reactions ? corners.reactions.x - SEAT_LINE.top.toKey * u : window.width - frame.tableRight, centre: null, y: topRow.y + topRow.h / 2 };
    return { name: room, mark: room };
  }
  const { rim } = layout;
  const room =
    dir === "left"
      ? { left: frame.leftPad + CLEAR.edge, right: rim.x - CLEAR.apart, centre: at.x }
      : { left: rim.x + rim.w + CLEAR.apart, right: window.width - frame.rightPad - CLEAR.edge, centre: at.x };
  return { name: { ...room, y: at.y + SEAT_LINE.side.name * u }, mark: { ...room, y: at.y + SEAT_LINE.side.mark * u } };
}

/** Under a watched seat's medal: its name's middle, and that one over the table's foot, in points of the furniture; and what the outer card of a wide hand turns past its window. */
const WATCHED = { name: 15, foot: 11, turned: 3 };

/** The viewer's own seat where the viewer only watches: in PASSA's place, its name right under its medal, since its hand lies beside it. Where the table is too low for that under the side seat's words, it stands lower, and then smaller. */
export function watchedSeat({ anchors, buttons: { passa }, seats, handWindow, rim, frame, window, furniture: u, scale }: TableLayout): { at: Rect; line: SeatLine } {
  const above = anchors.left.y + (SEAT_LINE.side.mark + SEAT_LINE.markH / 2) * u + CLEAR.apart;
  const tall = 0.5 + figureReach(scale, "left", 1).over;
  const stands = passa.y + passa.h - WATCHED.foot * u;
  const lowest = window.height - frame.surplus - frame.bottomPad * OVER_INSET - CLEAR.edge - (SEAT_LINE.nameH / 2) * u;
  const y = Math.max(stands, Math.min(lowest, above + tall * seats.left.w + WATCHED.name * u));
  const w = Math.min(seats.left.w, (y - WATCHED.name * u - above) / tall);
  // The bead of its last seconds stands off its side, clear of the glass.
  const reach = CLEAR.edge + (0.5 + (SEAT_SECONDS.out * u) / seats.left.w) * w;
  const centre = Math.min(Math.max(passa.x + passa.w / 2, frame.leftPad + reach), window.width - frame.rightPad - reach);
  const left = passa.x < handWindow.x;
  const off = CLEAR.apart + WATCHED.turned * u;
  const room = left ? { left: frame.leftPad + CLEAR.edge, right: Math.min(handWindow.x - off, rim.x - CLEAR.apart) } : { left: Math.max(handWindow.x + handWindow.w + off, rim.x + rim.w + CLEAR.apart), right: window.width - frame.rightPad - CLEAR.edge };
  return { at: { x: centre - w / 2, y: y - WATCHED.name * u - w, w, h: w }, line: { ...room, centre, y, beside: true } };
}

export interface Seating {
  viewerSeat: number;
  players: readonly Player[];
  opponents: OpponentArrangement<Player>;
}

/** A hand card's starting pose from the pile: its drawn slot if the hand reported one, else the seat's point at hand scale. A slot that is no number would stay in the card's transform for good, and iOS draws no such card. */
export function ownSlotFrom(origin: Delta, own: CardFrom | undefined): CardFrom {
  return own && [own.x, own.y, own.rot, own.scale].every(Number.isFinite)
    ? { ...own, x: own.x + origin.dx, y: own.y + origin.dy }
    : { x: origin.dx, y: origin.dy, rot: 0, scale: HAND_SCALE / FIELD_SCALE };
}
