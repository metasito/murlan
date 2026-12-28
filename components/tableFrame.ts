// Screen frame and safe-area maths: what the window leaves the table to use.
//
// JSX-free, runtime imports relative — docs/agents/checks.md, "Node's TypeScript loader".

import { drawnShortEdge } from "./cardFaceModel.ts";
import { FIELD_TABLE_SHARE, FIELD_WIDTH_SHARE, HAND_WIDTH_SHARE, HAND_ZONE_GAP, KEY_ASPECT, CLEAR, KEY_RING_REACH, SIDE_SEAT_IN, actionBtnSize, figureReach, keyScale, topRowApart, topRowH, topRowTouch } from "./seatLayout.ts";
import { drawnFanBounds } from "./fanGeometry.ts";
import type { TableLayout } from "./tableLayout.ts";

// ─── The table's own pads ─────────────────────────────────────────────────────

const PAD_TOP = 14;
const PAD_BOTTOM = 20;
/** Between two things drawn on the table's top row, and from a banner to its band's edge. */
const PAD_INNER = 10;
/** The notch of most phones lying down, which the design's margin already clears: it moves nothing. */
const NOTCH = 44;
/**
 * The side margin, in points of the furniture: the design's on a window as wide as its own, less on a narrower one,
 * whose hand and top row need the width. Both sides take the same, so the table stands on the window's centre line.
 */
const MARGIN = { full: NOTCH + CLEAR.edge, least: 14, narrowest: 748 };

/** How far a turned card at the end of the widest pile reaches past the pile's own width. */
export const PILE_TURN_OUT = 1;
/** The same of the hand past the window it is drawn in, in points of the furniture. */
const HAND_TURN_OUT = 6.5;

// ─── Table frame ──────────────────────────────────────────────────────────────

export interface EdgeInsets {
  top: number;
  bottom: number;
  left: number;
  right: number;
}

/**
 * Height the table is given but was not scaled for.
 *
 * `tableScale` stops at `MAX_SHORT_EDGE`, and follows the width of a window squarer than
 * `MIN_ASPECT`, so there the contents are drawn for less than the window's height. Zero on every phone.
 */
export function surplusHeight(width: number, height: number, scale: number): number {
  // Portrait is not a state the table lays out in, and there the height is the
  // long edge — the subtraction below would read the whole difference between
  // the two edges as surplus.
  if (height > width) return 0;
  return Math.max(0, height - drawnShortEdge(scale));
}

export interface ScreenPads {
  topPad: number;
  bottomPad: number;
  leftPad: number;
  rightPad: number;
}

function wantedMargin(width: number, scale: number): number {
  const u = keyScale(scale);
  return Math.min(MARGIN.full, Math.max(MARGIN.least, (width / u - MARGIN.narrowest) / 2)) * u;
}
export function sideMargin(width: number, insets: EdgeInsets, scale: number): number {
  return Math.max(wantedMargin(width, scale), insets.left + CLEAR.edge, insets.right + CLEAR.edge);
}

export interface TableFrame extends ScreenPads {
  /** From the left edge to the score, past the menu key: where the settings sheet opens from. */
  rail: number;
  /** Air between two things on the top row. */
  pad: number;
  tableLeft: number;
  tableTop: number;
  tableRight: number;
  tableBottom: number;
  /**
   * Half of `surplusHeight` — the height at each end of a window that the
   * contents were never sized for. It is already inside
   * `tableTop`; anything measuring from the *bottom* edge has to subtract it
   * itself, because the hand deliberately runs past `tableBottom` to the
   * device's own edge and so cannot use that as its floor.
   */
  surplus: number;
  /** From either edge to PASSA or GIOCA, the ring round it included in what stands clear of a notch. */
  keyIn: number;
  /** How wide PASSA and GIOCA stand: narrower beside a notch, which is not the hand's to pay for. */
  keyW: number;
  /** Width available to the hand row between the PASSA and GIOCA buttons. */
  handAvailW: number;
  /** …and the share of it the hand aims at — see HAND_WIDTH_SHARE. */
  handRoomW: number;
  /** Width the field's arc may take, bounded by what the side seats leave. */
  fieldRoomW: number;
}

/** What a side seat takes from its table edge: its medal, and the hand held before it or its hat. */
export function sideColumnW(scale: number): number {
  return SIDE_SEAT_IN * keyScale(scale) + Math.max(drawnFanBounds(scale).sideReach, figureReach(scale, "left").half);
}

/**
 * The box the table's contents lay out in: the top row and the seats sit inside the margins, and the
 * hand runs past the bottom. `tableRight` and `tableBottom` are distances from the right and
 * bottom edges, matching the absolutely-positioned style props they feed.
 */
export function computeTableFrame(opts: {
  width: number;
  /** The window's own height — what the scale cap is measured against. */
  height: number;
  /**
   * Straight from `useSafeAreaInsets()`. On web that reads the real `env(safe-area-inset-*)`
   * values (react-native-safe-area-context's web polyfill), which requires `viewport-fit=cover` on
   * the viewport meta — see public/index.html — or every side reads 0 regardless of device.
   */
  insets: EdgeInsets;
  scale: number;
  /** The least air beside the table, where it is drawn smaller than its window would have it. */
  margin?: number;
}): TableFrame {
  const { top: topPad, bottom: bottomPad, left: leftPad, right: rightPad } = opts.insets;
  // Past `MAX_SHORT_EDGE` the scale stops growing but the window does not, so
  // there is height the contents were never sized for. It becomes pad at both
  // ends rather than being left to the band between the seats and the hand —
  // stretching one gap is what made a tablet read as a scaled-up phone (#586).
  const surplus = surplusHeight(opts.width, opts.height, opts.scale) / 2;

  const u = keyScale(opts.scale);
  const margin = opts.margin ?? 0;
  const tableLeft = Math.max(margin, sideMargin(opts.width, opts.insets, opts.scale));
  const tableRight = tableLeft;
  const tableTop = Math.max(PAD_TOP * u, topPad) + surplus;
  const tableBottom = Math.max(PAD_BOTTOM * u, bottomPad) + surplus;
  const tableW = opts.width - tableLeft - tableRight;
  // What the keys give up to have the clock round them clear of a notch is no card's.
  const ring = KEY_RING_REACH * u;
  const notch = Math.max(leftPad, rightPad, tableLeft >= MARGIN.full ? NOTCH : 0);
  const keyIn = Math.max(tableLeft, notch + CLEAR.edge + ring);
  const handIn = Math.max(margin, wantedMargin(opts.width, opts.scale), leftPad, rightPad) + HAND_ZONE_GAP * u + actionBtnSize(opts.scale) * KEY_ASPECT;
  const handAvailW = opts.width - 2 * handIn;
  const keyW = Math.min(actionBtnSize(opts.scale) * KEY_ASPECT, handIn - HAND_TURN_OUT * u - CLEAR.apart - ring - keyIn);

  return {
    topPad,
    bottomPad,
    leftPad,
    rightPad,
    rail: tableLeft + (topRowH(u) + topRowTouch(u)) / 2 + topRowApart(u),
    pad: PAD_INNER * u,
    tableLeft,
    tableTop,
    tableRight,
    tableBottom,
    surplus,
    keyIn,
    keyW,
    handAvailW,
    handRoomW: Math.min(handAvailW, opts.width * HAND_WIDTH_SHARE),
    fieldRoomW: Math.min(tableW - (sideColumnW(opts.scale) + CLEAR.apart + PILE_TURN_OUT) * 2, opts.width * FIELD_WIDTH_SHARE, tableW * FIELD_TABLE_SHARE),
  };
}

export const isTableRoute = (pathname: string) => pathname.startsWith("/game");

/**
 * Top edge the notification banner may start at without covering the table's own chips — which
 * carry the combination on the felt and whose turn it is, exactly the things an AFK or takeover
 * notice is explaining. `layout` is null when not landscape: the only orientation the table runs
 * in; a menu screen in landscape has no such band, and stepping over it there costs the screen
 * the band's height, so its caller passes null there.
 */
export function bannerTop(layout: Pick<TableLayout, "chipsBottom"> | null, topPad: number): number {
  return layout ? layout.chipsBottom : topPad;
}

// ─── The table ────────────────────────────────────────────────────────────────
//
// Sized for the drawn cap's hands (`drawnFanBounds`), never for a count: a seat's place, and the pile's
// between them, must not move as a hand shrinks or a seat goes out.

/** In points of the furniture: the top seat's middle from the table's top line, or lower where its hat needs it, and the rim's upper edge from there, behind the figure and over its hand. */
const TOP_SEAT_AT = 27;
const RIM_UNDER = 12;

/** `seatScale` is the one the top seat stands at (`TableLayout.stands`). */
export function topSeatY(frame: Pick<TableFrame, "tableTop" | "topPad" | "surplus">, seatScale: number): number {
  return Math.max(frame.tableTop + TOP_SEAT_AT * keyScale(seatScale), topSeatEdge(frame) + figureReach(seatScale, "top").over);
}

/** How high the top seat's hat may reach. */
export const topSeatEdge = (frame: Pick<TableFrame, "topPad" | "surplus">) => frame.topPad + frame.surplus + CLEAR.edge;

/** The rounded table the cloth covers, its rim included, in window points; it runs off the window's foot. */
export function rimOf(frame: Pick<TableFrame, "tableLeft" | "tableTop" | "topPad" | "surplus">, width: number, height: number, scale: number, seatScale = scale): { x: number; y: number; w: number; h: number } {
  const x = frame.tableLeft + sideColumnW(scale) + CLEAR.apart;
  const y = topSeatY(frame, seatScale) + RIM_UNDER * keyScale(seatScale);
  return { x, y, w: width - 2 * x, h: height - y };
}

/** The top seat's column: its medal, and its hand reaching past it toward the pile. */
export function topBandHeight(frame: Pick<TableFrame, "tableTop" | "topPad" | "surplus">, seatScale: number): number {
  return topSeatY(frame, seatScale) - frame.tableTop + drawnFanBounds(seatScale).topReach;
}
