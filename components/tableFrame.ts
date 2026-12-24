// Screen frame and safe-area maths: what the window leaves the table to use.
//
// JSX-free, runtime imports relative — docs/agents/checks.md, "Node's TypeScript loader".

import { drawnShortEdge } from "./cardFaceModel.ts";
import { FIELD_WIDTH_SHARE, HAND_WIDTH_SHARE, HAND_ZONE_GAP, KEY_ASPECT, RIM_IN, SIDE_SEAT_IN, TOP_ROW_H, actionBtnSize, keyScale } from "./seatLayout.ts";
import { drawnFanBounds } from "./fanGeometry.ts";
import type { Rect, TableLayout } from "./tableLayout.ts";

// ─── The table's own pads ─────────────────────────────────────────────────────

const PAD_TOP = 14;
const PAD_BOTTOM = 20;
/** Between two things drawn on the table's top row, and from a banner to its band's edge. */
const PAD_INNER = 10;
/**
 * The side margin, in points of the furniture: the design's on a window as wide as its own, less on a narrower one,
 * whose hand and top row need the width. Both sides take the same, so the table stands on the window's centre line.
 */
const MARGIN = { full: 47, least: 14, narrowest: 750 };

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

export function sideMargin(width: number, insets: EdgeInsets, scale: number): number {
  const u = keyScale(scale);
  const wanted = Math.min(MARGIN.full, Math.max(MARGIN.least, (width / u - MARGIN.narrowest) / 2));
  return Math.max(wanted * u, insets.left, insets.right);
}

export interface TableFrame extends ScreenPads {
  /** From the left edge to the bar, past the menu key: where the settings sheet opens from. */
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
  /** Width available to the hand row between the PASSA and GIOCA buttons. */
  handAvailW: number;
  /** …and the share of it the hand aims at — see HAND_WIDTH_SHARE. */
  handRoomW: number;
  /** Width the field's arc may take, bounded by what the side seats leave. */
  fieldRoomW: number;
}

/** What a side seat takes from its table edge: its medal and the hand held before it. */
function sideColumnW(scale: number): number {
  return SIDE_SEAT_IN * keyScale(scale) + drawnFanBounds(scale).sideReach;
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
}): TableFrame {
  const { top: topPad, bottom: bottomPad, left: leftPad, right: rightPad } = opts.insets;
  // Past `MAX_SHORT_EDGE` the scale stops growing but the window does not, so
  // there is height the contents were never sized for. It becomes pad at both
  // ends rather than being left to the band between the seats and the hand —
  // stretching one gap is what made a tablet read as a scaled-up phone (#586).
  const surplus = surplusHeight(opts.width, opts.height, opts.scale) / 2;

  const u = keyScale(opts.scale);
  const tableLeft = sideMargin(opts.width, opts.insets, opts.scale);
  const tableRight = tableLeft;
  const tableTop = Math.max(PAD_TOP * u, topPad) + surplus;
  const tableBottom = Math.max(PAD_BOTTOM * u, bottomPad) + surplus;
  const tableW = opts.width - tableLeft - tableRight;
  const handAvailW = tableW - (actionBtnSize(opts.scale) * KEY_ASPECT + HAND_ZONE_GAP * u) * 2;

  return {
    topPad,
    bottomPad,
    leftPad,
    rightPad,
    rail: tableLeft + (TOP_ROW_H + PAD_INNER) * u,
    pad: PAD_INNER * u,
    tableLeft,
    tableTop,
    tableRight,
    tableBottom,
    surplus,
    handAvailW,
    handRoomW: Math.min(handAvailW, opts.width * HAND_WIDTH_SHARE),
    fieldRoomW: Math.min(tableW - sideColumnW(opts.scale) * 2, opts.width * FIELD_WIDTH_SHARE),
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

/** From the table's top line: the top seat's middle and the rim's upper edge, in points of the furniture. */
const TOP_SEAT_AT = 27;
const RIM_AT = 54;

export function topSeatY(frame: Pick<TableFrame, "tableTop">, scale: number): number {
  return frame.tableTop + TOP_SEAT_AT * keyScale(scale);
}

/** The rounded table the cloth covers, its rim included, in window points; it runs off the window's foot. */
export function rimOf(frame: Pick<TableFrame, "tableLeft" | "tableTop">, width: number, height: number, scale: number): { x: number; y: number; w: number; h: number } {
  const u = keyScale(scale);
  const x = frame.tableLeft + RIM_IN * u;
  const y = frame.tableTop + RIM_AT * u;
  return { x, y, w: width - 2 * x, h: height - y };
}

/** The drawn rim's width and corner, and its cloth's inset, in the picture's own units (components/table/tablePicture.tsx). */
export const RIM_ART = { rimW: 576, corner: 102, rim: 14 };

/** The cloth inside its rim, in the window, with the corner of its top two. */
export function clothOf(rim: Rect): Rect & { corner: number } {
  const unit = rim.w / RIM_ART.rimW;
  const inset = RIM_ART.rim * unit;
  return { x: rim.x + inset, y: rim.y + inset, w: rim.w - 2 * inset, h: rim.h - inset, corner: (RIM_ART.corner - RIM_ART.rim) * unit };
}

/** The top seat's column: its medal, and its hand reaching past it toward the pile. */
export function topBandHeight(scale: number): number {
  return TOP_SEAT_AT * keyScale(scale) + drawnFanBounds(scale).topReach;
}
