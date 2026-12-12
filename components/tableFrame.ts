// Screen frame and safe-area maths: what the window leaves the table to use.
//
// JSX-free, runtime imports relative — docs/agents/checks.md, "Node's TypeScript loader".

import { Spacing } from "../lib/tokens.ts";
import { drawnShortEdge } from "./cardFaceModel.ts";
import {
  FIELD_WIDTH_SHARE,
  HAND_WIDTH_SHARE,
  HAND_ZONE_GAP,
  actionBtnSize,
  drawnDisc,
  seatGap,
  seatLabelH,
} from "./seatLayout.ts";
import { drawnFanBounds } from "./fanGeometry.ts";
import type { TableLayout } from "./tableLayout.ts";

// ─── The table's own pads ─────────────────────────────────────────────────────
//
// The felt runs edge to edge: there is no frame, and the lamp is what shapes
// it. What the table does keep are its own pads, which scale with it and are
// floored by whatever safe area the device actually reports.

const PAD_TOP = 13;
const PAD_BOTTOM = 13;
/** The edge opposite the rail, floored at the rail's own width so the table sits on the window's centre line. */
const PAD_AWAY = 17;
/** From the rail, or the safe edge, to the first thing drawn over the felt. */
const PAD_INNER = 10;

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
 * `cardScale` caps at `MAX_SHORT_EDGE`, so on a window taller than that the
 * contents are drawn for the cap while the window keeps its own height. Zero
 * everywhere below the cap, which is every phone.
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

// ─── Control rail ─────────────────────────────────────────────────────────────
//
// A cutout can never sit on a card, but it sits happily between two controls.
// The rail is the left edge's column whichever way the phone is turned: menu
// knob at the top, reactions knob at the bottom, and a cutout on that edge in
// the gap between them. A cutout on the right is cleared by the right pad.

/** Air on both sides of a 44pt knob — the width the rail holds with no cutout. */
const RAIL_FLOOR = 58;
/** …and what it grows to on a large screen, before any cutout is considered. */
const RAIL_SCALED = 52;
/** Clearance between the cutout's own edge and the knobs either side of it. */
const RAIL_CUTOUT_CLEARANCE = 12;

/**
 * The rail's width. The floor is what keeps a notchless phone laid out exactly
 * like a notched one: below `RAIL_FLOOR - RAIL_CUTOUT_CLEARANCE` of inset the
 * rail is already wider than the cutout, so the cutout appearing moves nothing.
 */
export function railWidth(leftInset: number, scale: number): number {
  return Math.max(RAIL_FLOOR, RAIL_SCALED * scale, leftInset + RAIL_CUTOUT_CLEARANCE);
}

export interface TableFrame extends ScreenPads {
  /** Width of the control rail, always against the left edge. */
  rail: number;
  /** From an edge to the first thing drawn over the felt. */
  pad: number;
  tableLeft: number;
  tableTop: number;
  tableRight: number;
  tableBottom: number;
  /**
   * Half of `surplusHeight` — the height at each end of a window taller than
   * the scale cap that the contents were never sized for. It is already inside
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

/** Air between a side seat's ring and its table edge. */
export const SIDE_SEAT_GAP = Spacing.sm;

/** What a side seat takes from its table edge: its ring and the fan leaning in from it. */
function sideColumnW(scale: number): number {
  return SIDE_SEAT_GAP + drawnDisc(scale) / 2 + drawnFanBounds(scale).sideReach;
}

/**
 * The box the table's contents lay out in. Not the felt — the felt is the
 * whole screen — but everything drawn over it: the rail eats the left edge,
 * the chips and the seats sit inside the pads, and the hand runs past the
 * bottom. `tableRight` and `tableBottom` are distances from the right and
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
  /** The table's own scale — the rail widens with it. */
  scale: number;
}): TableFrame {
  const { top: topPad, bottom: bottomPad, left: leftPad, right: rightPad } = opts.insets;
  // Past `MAX_SHORT_EDGE` the scale stops growing but the window does not, so
  // there is height the contents were never sized for. It becomes pad at both
  // ends rather than being left to the band between the seats and the hand —
  // stretching one gap is what made a tablet read as a scaled-up phone (#586).
  const surplus = surplusHeight(opts.width, opts.height, opts.scale) / 2;

  // The play area starts at the rail's outer edge, and everything centred on the
  // table centres on that box rather than on the screen — centring on 50% puts
  // the pile and the top seat ~17px off on an 844pt phone.
  const rail = railWidth(leftPad, opts.scale);
  const tableLeft = rail;
  const tableTop = Math.max(PAD_TOP * opts.scale, topPad) + surplus;
  const tableBottom = Math.max(PAD_BOTTOM * opts.scale, bottomPad) + surplus;
  const tableRight = Math.max(PAD_AWAY * opts.scale, rightPad, tableLeft);
  const tableW = opts.width - tableLeft - tableRight;
  const handAvailW = tableW - (actionBtnSize(opts.scale) + HAND_ZONE_GAP * opts.scale) * 2;

  return {
    topPad,
    bottomPad,
    leftPad,
    rightPad,
    rail,
    pad: PAD_INNER * opts.scale,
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

/**
 * Top edge the notification banner may start at without covering the table's own chips — which
 * carry the combination on the felt and whose turn it is, exactly the things an AFK or takeover
 * notice is explaining. `layout` is null when not landscape: the only orientation the table runs
 * in, and on a menu screen in landscape the band the banner steps over is empty, so it costs
 * nothing there.
 */
export function bannerTop(layout: Pick<TableLayout, "chipsBottom"> | null, topPad: number): number {
  return layout ? layout.chipsBottom : topPad;
}

/**
 * Where the notification banner stands in landscape: beside the across seat's column when that
 * span holds `minWidth`, otherwise under the top band, across the banner band, so it
 * never covers the across seat. Portrait has no table under it.
 */
export function bannerPlace(
  layout: Pick<TableLayout, "chipsBottom" | "bannerBand" | "bannerBeside" | "topBand" | "window"> | null,
  topPad: number,
  minWidth: number
): { top: number; left?: number; right?: number } {
  if (!layout) return { top: topPad };
  const { left, right } = layout.bannerBeside;
  if (layout.window.width - left - right >= minWidth) return { top: layout.chipsBottom, left, right };
  return { top: layout.topBand.y + layout.topBand.h, ...layout.bannerBand };
}

// ─── Seat bands ───────────────────────────────────────────────────────────────
//
// Sized for the drawn cap, never for a count: a seat's place, and the pile's between them, must
// not move as a hand shrinks or a seat goes out.

/** The top seat's column: its label, ring and fan (components/table/seats.tsx `OpponentSeat`). */
export function topBandHeight(scale: number): number {
  return seatLabelH(scale) + drawnDisc(scale) + seatGap(scale) + drawnFanBounds(scale).topH;
}

/** A side seat's slot: its ring, or its turned fan when that is taller; the ring centres in it. */
export function sideSlotHeight(scale: number): number {
  return Math.max(drawnDisc(scale), drawnFanBounds(scale).sideH);
}
