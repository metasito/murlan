// Where everything on the table sits, decided once per window: the frame, the seats' points, the
// float, the bar, the corner keys, the hand zone and its buttons, the table's box and
// the score pill. The table's views are placed from these, and tableRects.ts reads the same.
//
// JSX-free, runtime imports relative — docs/agents/checks.md, "Node's TypeScript loader".

import type { Player } from "@/lib/game/gameEngine";
import { CARD_H, CARD_W, FIELD_SCALE, HAND_SCALE, handCardSize, type HandCardSize, physicalTouchTarget, tableScale } from "./cardFaceModel.ts";
import { pileReachBelow, type CardFrom } from "./flightPose.ts";
import { actionBtnSize, HAT_RISE, handVisibleH, HAND_ZONE_ALIGN, HAND_ZONE_H, KEY_ASPECT, keyFoot, keyScale, SEAT_LINE, SEAT_RING, seatDisc, SIDE_SEAT_IN, TOP_ROW_H, type FlyDirection, type OpponentArrangement, type OpponentSide, type SeatLine } from "./seatLayout.ts";
import { aligned } from "./flexAlign.ts";
import { drawnFanBounds, FAN } from "./fanGeometry.ts";
import { phraseRoomH } from "./phrasePlaces.ts";
import { chosenLift, layoutHandRow } from "./handLayout.ts";
import { pillAnchorFor, voteTop, type PillAnchor } from "./table/scorePillModel.ts";
import { floatAboveFoot, noticeBox, pileNoteBelowPile, resultRowH, tableNoteRowH, type TurnPillSays } from "./table/noticeModel.ts";
import { computeTableFrame, rimOf, topBandHeight, topSeatY, type EdgeInsets, type TableFrame } from "./tableFrame.ts";

/** The pile's least height: `pile.tsx` draws its area at least this tall, and `pile` is placed at it. */
export const PILE_MIN_H = 80;
/** The least air between the pile's foot and a lifted hand card, at scale 1. */
export const PILE_HAND_GAP = 6;
/** How far over the pile's middle the side seats' middles stand, in points of the furniture. */
const SIDES_ABOVE_PILE = 21;
/** The carved suit's middle under the rim's top edge, which the pile stands on where a rise of `PILE_RISE` over halfway between the hands reaches it. */
const SUIT_IN = 131;
const PILE_RISE = 30;
/** The turn's light, in points of the furniture: its size, and how far its middle stands off the seat's, or over the foot of the hand. */
const SEAT_LIGHT = { w: 460, h: 360, toCloth: 42, toHand: 36, up: 6 };
const HAND_LIGHT = { w: 680, h: 236, up: 54 };
const BOMB_WORD_H = 39;
/** The bar's left half, which says whose turn it is; the last play has the rest. */
const TURN_HALF_W = 126;
/** The least of a name the score leaves the top seat; short of it the score says less. */
const TOP_NAME_LEAST = 100;
/** The widest hand a table deals, which the pile stands high enough above for a chosen card to rise its whole lift (3 seats: 54 cards split three ways). */
export const WIDEST_DEAL = 18;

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

export interface TableLayout {
  scale: number;
  window: { width: number; height: number };
  frame: TableFrame;
  handCardH: number;
  handZoneH: number;
  /** Each seat's point and the pile's centre, in window points: a ring's centre, or the hand zone's. */
  anchors: Record<FlyDirection | "pile", Point>;
  /** A seat's point from the pile: where its throw starts, a closed trick is swept, and a dealt card lands. */
  seatPoint(dir: FlyDirection): Delta;
  /** The float slot's top edge: `.floatchip`, above the hand row's floor. */
  floatTop: number;
  /** The exchange give's ask: its bottom edge as a distance from the window's bottom, a gap above the pile note and the pile's foot, which no picked card's lift reaches. */
  givePromptBottom: number;
  /** The band a refused play's float stands in beside GIOCA: GIOCA's top as a distance from the window's bottom, and the table's side margins. */
  floatBeside: { giocaTopFromBottom: number; left: number; right: number; mirrored: boolean };
  /** Bottom edge of the pills and the last play's line: the banner band's top, and the notification banner's in landscape. */
  chipsBottom: number;
  /** The banner band's sides, a pad inside the table's, as distances from the window's edges; its top is `chipsBottom`. */
  bannerBand: { left: number; right: number };
  /** A vote's corner under the score pill at rest: `right` from the window's right edge, `top` from its top; `room` is its width before it meets the top seat's name. */
  votes: { right: number; top: number; room: number };
  /** The round's result and the vote beside it: at the foot of the strip between the pile and the hand. */
  result: Rect;
  /** The room a note no seat says stands in: over the pile's foot in play, clear above the round's `result`, and in the keys' row under the match board, which takes the keys away. */
  noteRoom: Record<TableStage, Rect>;
  /** The panel of a viewer whose seat was given away, centred on the pile, clear of every seat. */
  seatLost: Rect;
  /** The middle of the box the table's contents lay out in. */
  tableCentre: Point;
  /** The scale of the table's furniture: its rim, seats, fans and top row (`keyScale`). */
  furniture: number;
  /** The rounded table the cloth covers, its rim included; it runs off the window's foot. */
  rim: Rect;
  /** Where the turn's light lies: between the seat on the move and its hand, or under the viewer's. */
  turnLight: Record<FlyDirection, Rect>;
  /** The bomb's word, between the pile and the hand at its highest rest. */
  bombWord: { centreX: number; y: number; h: number };
  /** The bar at the top left, right of the menu key and clear of the top seat's medal. */
  bar: Rect;
  /** What the bar says on its left: whose turn it is in its left half, or a sentence over the whole bar. */
  turnPill(says: TurnPillSays): Rect & { lines: number };
  /** The last play, in the bar's right half. */
  lastPlay: Rect;
  /** The exchange's note, centred under the pile, which is empty while an exchange runs. */
  pileNote: { centreX: number; top: number; h: number; room: number };
  /** The menu key's box at the top left, and the reactions key's at the top right where the table has one: drawn `TOP_ROW_H` across in the middle of a full touch target. */
  corners: { menu: Rect; reactions: Rect | null };
  /** The band across the table's head, the drawn cap's height: the top seat hangs centred from its top edge. */
  topBand: Rect;
  /** The band between the top band and the hand zone, the table's width: the side seats stand in it, the pile halfway down to the resting hand. */
  midBand: Rect;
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
  /** The hand zone at its designed place; its row stands on the window's edge, its buttons on `keyFoot`. */
  handZone: Rect;
  /** One key's height of table width, standing on the hand zone's top edge or, where the pile reaches lower, under the pile's foot: clear of every seat's plate and fan, and over the hand zone's empty padding. */
  dock: Rect;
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
  /** The lowest the standings may open to: clear of the right seat's hat and hand. */
  standingsFoot: number;
}

/**
 * The bands are the drawn cap's (`topBandHeight`), never a count's, so no seat moves as a hand
 * shrinks. docs/adr/0002-a-play-leaves-the-seat-it-was-thrown-from.md §1.
 */
export function tableLayout(i: { width: number; height: number; insets: EdgeInsets; playOnLeft?: boolean; reactions?: boolean }): TableLayout {
  const { width, height, playOnLeft = false, reactions = false } = i;
  const scale = tableScale(i);
  const frame = computeTableFrame({ ...i, scale });
  const handCardH = CARD_H(scale * HAND_SCALE);
  const handZoneH = HAND_ZONE_H(handCardH);
  const u = keyScale(scale);
  const topH = topBandHeight(scale);
  const midTop = frame.tableTop + topH;
  const tableFloor = height - frame.surplus;
  const midH = tableFloor - midTop - handZoneH;
  const tableW = width - frame.tableLeft - frame.tableRight;
  const x = frame.tableLeft + tableW / 2;
  const handZone = { x: frame.tableLeft, y: tableFloor - handZoneH, w: tableW, h: handZoneH };
  const topBand = { x: frame.tableLeft, y: frame.tableTop, w: tableW, h: topH };
  const midBand = { x: frame.tableLeft, y: midTop, w: tableW, h: midH };
  const handWindow = { x: x - frame.handAvailW / 2, y: handZone.y, w: frame.handAvailW, h: handZone.h };
  const lifted = handCardSize(scale, true, false);
  const reachOf = (size: HandCardSize) =>
    layoutHandRow({ ids: Array.from({ length: WIDEST_DEAL }, (_, i) => String(i)), size, roomW: frame.handRoomW, availW: handWindow.w, ceiling: Infinity }).reach;
  const handReach = reachOf(lifted);
  const pileHalfH = CARD_H(scale * FIELD_SCALE) / 2;
  const handGap = PILE_HAND_GAP * scale;
  const handFloor = handWindow.y + handWindow.h;
  const liftClear = handFloor - handReach - chosenLift(lifted.h, Infinity) - handGap - pileHalfH;
  const handTop = handFloor - handVisibleH(handCardH);
  const backsTop = handFloor - reachOf(handCardSize(scale, false, true));
  const rim = rimOf(frame, width, height, scale);
  const halfway = (midTop + handTop) / 2;
  const onSuit = Math.min(halfway, Math.max(rim.y + SUIT_IN * u, halfway - PILE_RISE * u));
  const pileY = Math.max(midTop + Math.max(PILE_MIN_H, 2 * pileHalfH) / 2, Math.min(onSuit, liftClear));
  const btn = actionBtnSize(scale);
  const btnY = aligned(HAND_ZONE_ALIGN, handZone.y, handZone.h - keyFoot(frame.bottomPad, scale), btn);
  const { sideReach, sideH, topW } = drawnFanBounds(scale);
  const seatFoot = (SEAT_LINE.side.mark + SEAT_LINE.markH / 2) * u;
  const sideAim = Math.max(rim.y + frame.pad + sideH / 2, Math.min(pileY - SIDES_ABOVE_PILE * u, btnY - phraseRoomH(scale) - seatFoot));
  // The middle back of a full side hand lies square to the screen, and a renderer snaps a square edge to its own pixels.
  const halfBack = (FAN.cardW * u) / 2;
  const sideY = Math.floor(sideAim + halfBack) - halfBack;
  const sideColumn = SIDE_SEAT_IN * u + sideReach;
  const pileBand = { x: frame.tableLeft + sideColumn, y: midTop, w: tableW - 2 * sideColumn, h: 2 * (pileY - midTop) };
  const tableBox = { left: frame.tableLeft, top: frame.tableTop, right: frame.tableRight, bottom: frame.surplus };
  const table = { x: tableBox.left, y: tableBox.top, w: width - tableBox.left - tableBox.right, h: height - tableBox.top - tableBox.bottom };
  const knob = physicalTouchTarget(u);
  const row = TOP_ROW_H * u;
  const chipsBottom = frame.tableTop + row + frame.pad;
  const keyW = btn * KEY_ASPECT;
  const leftBtn = { x: frame.tableLeft, y: btnY, w: keyW, h: btn };
  const rightBtn = { x: width - frame.tableRight - keyW, y: btnY, w: keyW, h: btn };
  const [passa, gioca] = playOnLeft ? [rightBtn, leftBtn] : [leftBtn, rightBtn];
  const [passaSide, giocaSide]: Span[] = playOnLeft ? ["end", "start"] : ["start", "end"];
  const anchors: Record<FlyDirection | "pile", Point> = {
    pile: { x, y: pileY },
    top: { x, y: topSeatY(frame, scale) },
    bottom: { x, y: tableFloor - handZoneH / 2 },
    left: { x: frame.tableLeft + SIDE_SEAT_IN * u, y: sideY },
    right: { x: width - frame.tableRight - SIDE_SEAT_IN * u, y: sideY },
  };
  const pile = { x: pileBand.x, y: pileY - PILE_MIN_H / 2, w: pileBand.w, h: PILE_MIN_H };
  const pileFoot = pileY + pileHalfH + handGap;
  // The note stands under the side hands, between the marks beneath their seats.
  const note = pileNote(x, anchors.pile.y, scale, 2 * (x - anchors.left.x - SEAT_LINE.side.markIn * u));
  const medal = (dir: OpponentSide): Rect => {
    const d = seatDisc(scale, dir);
    return { x: anchors[dir].x - d / 2, y: anchors[dir].y - d / 2, w: d, h: d };
  };
  const seats = { top: medal("top"), left: medal("left"), right: medal("right") };
  const barX = frame.rail;
  const barRight = seats.top.x - SEAT_RING * u - frame.pad;
  const bar = { x: barX, y: frame.tableTop, w: barRight - barX, h: row };
  const turnW = Math.min(TURN_HALF_W * u, bar.w);
  const cornerY = frame.tableTop - (knob - row) / 2;
  const topNameLeft = anchors.top.x + SEAT_LINE.top.x * u;
  const pillRight = width - frame.tableRight - (reactions ? row + frame.pad : 0);
  const pill = pillAnchorFor({ right: pillRight, top: frame.tableTop, centreX: x, room: pillRight - topNameLeft - (TOP_NAME_LEAST + SEAT_LINE.top.toScore) * u }, u);
  const fansApart = Math.min(anchors.pile.x - (anchors.left.x + sideReach), anchors.right.x - sideReach - anchors.pile.x) - frame.pad;
  const lostW = Math.min(noticeBox("leftTable", scale).width ?? Infinity, 2 * fansApart);
  const sidesFoot = sideY + seatFoot;
  const seatLost = { x: anchors.pile.x - lostW / 2, y: pileBand.y, w: lostW, h: pileBand.h };
  const strip = { x: frame.tableLeft + frame.pad, w: tableW - 2 * frame.pad };
  const resultH = resultRowH(scale);
  const result = { ...strip, y: handTop - handGap - resultH, h: resultH };
  const noteH = tableNoteRowH(scale);
  const noteTop = Math.max(pileFoot, sidesFoot + Math.ceil(noteH));
  const overResult = Math.min(pileFoot, result.y - handGap - Math.ceil(noteH));
  const noteRoom = {
    play: { ...strip, y: noteTop, h: handZone.y - noteTop },
    result: { ...strip, y: overResult, h: result.y - handGap - overResult },
    board: { ...strip, y: gioca.y, h: gioca.h },
  };
  const lit = (at: Point, dx: number, dy: number, { w, h }: { w: number; h: number }): Rect => ({ x: at.x + (dx - w / 2) * u, y: at.y + (dy - h / 2) * u, w: w * u, h: h * u });
  const wordRoom = { y: pileY + pileHalfH, h: handFloor - handReach - pileY - pileHalfH };
  const wordH = Math.min(BOMB_WORD_H * u, wordRoom.h);
  return {
    scale,
    window: { width, height },
    frame,
    handCardH,
    handZoneH,
    anchors,
    seatPoint: (dir) => ({ dx: anchors[dir].x - anchors.pile.x, dy: anchors[dir].y - anchors.pile.y }),
    floatTop: tableFloor - frame.bottomPad - floatAboveFoot(scale),
    givePromptBottom: height - (Math.min(pileFoot, note.top) - handGap),
    floatBeside: { giocaTopFromBottom: height - gioca.y, left: frame.tableLeft, right: frame.tableRight, mirrored: playOnLeft },
    chipsBottom,
    bannerBand: { left: frame.tableLeft + frame.pad, right: frame.tableRight + frame.pad },
    votes: {
      right: width - pill.right,
      top: Math.max(voteTop(pill, u), anchors.top.y + (SEAT_LINE.top.mark + SEAT_LINE.markH / 2) * u + frame.pad / 2),
      room: pill.right - (anchors.top.x + topW / 2 + frame.pad),
    },
    result,
    noteRoom,
    seatLost,
    tableCentre: { x: (frame.tableLeft + width - frame.tableRight) / 2, y: (frame.tableTop + height - frame.surplus) / 2 },
    furniture: u,
    rim,
    turnLight: {
      left: lit(anchors.left, SEAT_LIGHT.toCloth, -SEAT_LIGHT.up, SEAT_LIGHT),
      right: lit(anchors.right, -SEAT_LIGHT.toCloth, -SEAT_LIGHT.up, SEAT_LIGHT),
      top: lit(anchors.top, 0, SEAT_LIGHT.toHand, SEAT_LIGHT),
      bottom: lit({ x, y: handFloor }, 0, -HAND_LIGHT.up, HAND_LIGHT),
    },
    bombWord: { centreX: x, y: wordRoom.y + (wordRoom.h - wordH) / 2, h: wordH },
    bar,
    turnPill: (says) => (says === "turn" ? { ...bar, w: turnW, lines: 1 } : { ...bar, lines: 2 }),
    lastPlay: { ...bar, x: bar.x + turnW, w: bar.w - turnW },
    pileNote: note,
    corners: {
      menu: { x: frame.tableLeft - (knob - row) / 2, y: cornerY, w: knob, h: knob },
      reactions: reactions ? { x: width - frame.tableRight - row - (knob - row) / 2, y: cornerY, w: knob, h: knob } : null,
    },
    topBand,
    midBand,
    seats,
    pileBand,
    pile,
    handZone,
    dock: { x: frame.tableLeft, y: Math.max(backsTop - handGap - knob, pileY + pileReachBelow(WIDEST_DEAL, CARD_W(scale * FIELD_SCALE), 2 * pileHalfH)), w: tableW, h: knob },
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
    standingsFoot: anchors.right.y - Math.max(HAT_RISE * seats.right.h, sideH / 2) - frame.pad / 2,
  };
}

/**
 * Where each seat's two lines stand: its name with its count, and under it what became of it. A side seat's run from
 * the safe edge to its own hand; the top seat's from its medal to the score as it is drawn at rest, whose left is `scoreLeft`.
 */
export function seatLines(layout: TableLayout, dir: OpponentSide, scoreLeft: number): { name: SeatLine; mark: SeatLine } {
  const { anchors, frame, furniture: u, window } = layout;
  const at = anchors[dir];
  const line = SEAT_LINE[dir === "top" ? "top" : "side"];
  const y = { name: at.y + line.name * u, mark: at.y + line.mark * u };
  if (dir === "top") {
    const left = at.x + SEAT_LINE.top.x * u;
    return {
      name: { left, right: scoreLeft - SEAT_LINE.top.toScore * u, centre: null, y: y.name },
      mark: { left, right: scoreLeft - SEAT_LINE.top.toScore * u, centre: null, y: y.mark },
    };
  }
  const outer = Math.max(SEAT_LINE.side.edge * u, dir === "left" ? frame.leftPad : frame.rightPad);
  const room = (inboard: number, lineY: number): SeatLine =>
    dir === "left"
      ? { left: outer, right: at.x + inboard * u, centre: at.x, y: lineY }
      : { left: at.x - inboard * u, right: window.width - outer, centre: at.x, y: lineY };
  return { name: room(SEAT_LINE.side.nameIn, y.name), mark: room(SEAT_LINE.side.markIn, y.mark) };
}

function pileNote(centreX: number, pileY: number, scale: number, room: number): TableLayout["pileNote"] {
  const h = noticeBox("pileNote", scale).height ?? 0;
  return { centreX, top: pileY + pileNoteBelowPile(scale) - h / 2, h, room };
}

export interface Seating {
  viewerSeat: number;
  players: readonly Player[];
  opponents: OpponentArrangement<Player>;
}

/** A hand card's starting pose from the pile: its drawn slot if the hand reported one, else the seat's point at hand scale. */
export function ownSlotFrom(origin: Delta, own: CardFrom | undefined): CardFrom {
  return own
    ? { ...own, x: own.x + origin.dx, y: own.y + origin.dy }
    : { x: origin.dx, y: origin.dy, rot: 0, scale: HAND_SCALE / FIELD_SCALE };
}
