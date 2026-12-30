// Seat and hand layout geometry for the shared game table.
//
// JSX-free, runtime imports relative — docs/agents/checks.md, "Node's TypeScript loader".

import { FontSize, IconSize } from "../lib/tokens.ts";
import { tableFontSize } from "./cardFaceModel.ts";
import type { Align } from "./flexAlign.ts";
import type { NoticeRun } from "./table/noticeModel.ts";

// ─── Layout constants ─────────────────────────────────────────────────────────
//
// Both game screens are laid out around these, and changing one without the
// other silently breaks a screen — `tests/ui-rules/layoutConstantsPinned.test.ts` is what
// pins their values.
// The card dimensions belong to cardFaceModel.ts, which draws the
// card; the rest are defined here rather than in the components/table/ files
// that read them, so one module owns the number and the frame maths in
// tableFrame.ts can use it directly.

/** A side seat's centre, in from the side margin, in points of the table's furniture (`keyScale`). */
export const SIDE_SEAT_IN = 45;
/** The least air, in window points, between any two things on the table, and from any of them to what the device leaves it. */
export const CLEAR = { apart: 6, edge: 4 };

const ACTION_BTN = 64;
/** PASSA and GIOCA's width for their height. */
export const KEY_ASPECT = 78 / 64;
/** Just past the largest phone's scale: from here on a control grows slower than the cards, which need the width. */
const CONTROL_FULL_SCALE = 1.2;
const CONTROL_GROWTH_PAST = 0.5;
/** GIOCA's sub-label, under its word: two lines at most. */
export const KEY_SUB_FS = 13;
/** The hairline round a lit or soft key's face. */
export const KEY_BORDER = 1;
/** A comfortable thumb, in physical points — never `48 * scale`. */
export const ACTION_BTN_FLOOR = 48;
const KEY_FOOT = 15;
/** How much of the inset under a home indicator the hand and the keys keep off: the indicator itself, and not the air the system leaves over it. */
export const OVER_INSET = 0.8;
/** How far above the window's foot the keys stand: their side and the ring round GIOCA clear of the home indicator. */
export function keyFoot(bottomPad: number, scale: number): number {
  const u = keyScale(scale);
  return Math.max(KEY_FOOT * u, bottomPad * OVER_INSET + CLEAR.edge + (KEY_SIDE + KEY_RING_REACH) * u);
}
/** Hand to button, and button to the edge of the play area. */
export const HAND_ZONE_GAP = 22;
/** The hand zone is lit while the viewer has something to do with it: a turn to play, or a giveback to choose. */
export function handRaised(i: { turnShown: boolean; isFinished: boolean; exchangeOpen: boolean; exchangeIsMine: boolean }): boolean {
  return (i.turnShown && !i.isFinished && !i.exchangeOpen) || i.exchangeIsMine;
}

/**
 * Where the hand zone holds its row and buttons. Bottom-aligned, not centred: the row's headroom is
 * there for a selected card's lift, which is above it. Centred, half that headroom sits *under* the
 * row and lifts the hand off the safe line, so the crop the cards are laid out against is a third
 * shallower than the one they were solved for — and the buttons stop sitting on the line the
 * prototype puts them on.
 */
export const HAND_ZONE_ALIGN: Align = "flex-end";

/** The scale the table's furniture is drawn at: its rim, seats, fans, top row, keys and margins. The cards of the hand and the pile keep the table's own. */
export function keyScale(scale: number): number {
  return scale <= CONTROL_FULL_SCALE ? scale : CONTROL_FULL_SCALE + (scale - CONTROL_FULL_SCALE) * CONTROL_GROWTH_PAST;
}

/** The table scale whose furniture is drawn at `furniture`: `keyScale` read backwards. */
export function scaleFor(furniture: number): number {
  return furniture <= CONTROL_FULL_SCALE ? furniture : CONTROL_FULL_SCALE + (furniture - CONTROL_FULL_SCALE) / CONTROL_GROWTH_PAST;
}

/** What a length held flat on every phone grows by on a larger table. */
export function pastPhone(scale: number): number {
  return Math.max(1, scale / CONTROL_FULL_SCALE);
}

export function actionBtnSize(scale: number): number {
  return Math.max(ACTION_BTN_FLOOR, ACTION_BTN * keyScale(scale));
}

/** A floating chip's own height. */
export function CHIP_H(scale: number): number {
  return 23 * scale;
}

/** The menu key, the score and the reactions key: one row, one height, no smaller on a small phone. */
const TOP_ROW_H = 44;
const TOP_ROW_TOUCH = 48;
const TOP_ROW_APART = 8;
const inRow = (points: number) => (scale: number) => points * Math.max(1, scale);
/** How tall the top row is drawn, what a press on any of it has at least, and the air between two of its touch areas. */
export const topRowH = inRow(TOP_ROW_H);
export const topRowTouch = inRow(TOP_ROW_TOUCH);
export const topRowApart = inRow(TOP_ROW_APART);
export const TOP_ROW_RADIUS = 12;
/**
 * The band the hand zone keeps above its row: what a chosen card rises into before it leaves the
 * zone, and tall enough for the keys. It is layout, not the lift: `chosenLift` (`handLayout.ts`) goes past it, into the room
 * `tableLayout` leaves under the pile, and sizing the zone to the full lift would move every other band.
 */
const HEADROOM_SHARE = 30 / 90;
export function handRowHeadroom(cardH: number): number {
  return cardH * HEADROOM_SHARE;
}

// ─── The hand's own band ──────────────────────────────────────────────────────
//
// The hand meets the device's bottom edge and is cropped by it, which buys the
// table height while making the cards bigger rather than smaller. The crop
// costs nothing: a card's index is at its top-left.

/** How much of a hand card falls past the hand zone's floor; its stock runs on under it (`HandRow.tail`). */
export const HAND_CROP = 24 / 90;

export function handRaise(bottomPad: number): number {
  return bottomPad * OVER_INSET;
}


/**
 * The part of a hand card the player actually sees — which is also how tall
 * PASSA and GIOCA are, so the row still reads as one band. They are never
 * cropped themselves: they sit on the safe line, clear of the home indicator.
 */
export function handVisibleH(cardH: number): number {
  return cardH * (1 - HAND_CROP);
}

/** The hand zone's own height. It stands on the screen's edge, or `handRaise` over it, and the cards run past that edge. */
export function HAND_ZONE_H(cardH: number): number {
  return handVisibleH(cardH) + handRowHeadroom(cardH);
}

/**
 * How far above the hand row's own baseline (`bottom: 0`, `hand.tsx`) the
 * exchange's flying card retires — `seatPoint("bottom")` lands it at
 * the hand zone's own vertical centre, `handZoneH / 2` above the table floor.
 *
 * The row's baseline is not that floor. The zone reserves `bottomPad` under
 * itself, and the row is then centred in the headroom above it, which lifts it
 * by `rowRise` again — so both terms come off, and neither may be assumed to
 * be zero. `cardH` is the *resting* hand card (`CARD_H(scale * HAND_SCALE)`),
 * because that is the one the flight's own geometry was solved against; a hand
 * drawn larger because the turn is the viewer's own does not move where the
 * flier stopped.
 *
 * The arriving card's own descent (`hand.tsx`'s descend entry) starts from this
 * point instead of the pile a freshly dealt card flies from
 * (`HandDeal.pile`), so the flier's landing and the card's mount are the same
 * point rather than two guesses that happen to be close.
 */
export function exchangeArrivalRise(
  cardH: number,
  rowRise: number
): number {
  return HAND_ZONE_H(cardH) / 2 - rowRise;
}

// ─── Width budgets ────────────────────────────────────────────────────────────
//
// Every arc takes a share of the table, never all the room it can reach. A
// hand of three does not stretch across the felt to fill it, and a thirteen-
// card run compresses and stops rather than pushing the seats off the edge.

/**
 * The hand's share. The span the hand fills and then compresses inside, so it
 * is the same width whether the player holds five cards or eighteen. A hand
 * whose step would fall under a finger's width reaches past it, up to
 * `handAvailW` (`computeHandLayout`, components/handLayout.ts).
 */
export const HAND_WIDTH_SHARE = 0.56;
/**
 * The field's share of the same width, bounded by what the seats leave it.
 * The prototype's own `layout()` is the authority for it and computes
 * `tb.width * .55`; #193's "45%" is a misquote of that line, not a target.
 */
export const FIELD_WIDTH_SHARE = 0.55;
/** And of the table the device leaves: a side seat's reaction stands between it and the widest play. */
export const FIELD_TABLE_SHARE = 0.6;

// ─── Seating ──────────────────────────────────────────────────────────────────

export type FlyDirection = "top" | "bottom" | "left" | "right";
export const OPPONENT_SIDES = ["top", "left", "right"] as const;
export type OpponentSide = (typeof OPPONENT_SIDES)[number];

/**
 * Which side of the table an opponent sits on, given how many seats clockwise
 * they are from the viewer and how many opponents there are in total.
 */
export function getOpponentPosition(steps: number, total: number): OpponentSide {
  if (total === 1) return "top";
  if (total === 2) return steps === 1 ? "right" : "top";
  if (steps === 1) return "right";
  if (steps === 2) return "top";
  return "left";
}

/**
 * Where a seat renders from the viewer's point of view. The viewer is always
 * at the bottom; everyone else is rotated around them. The single source of
 * truth for both the opponent slots and the flying-card direction.
 */
export function seatDirection(
  seat: number,
  viewerSeat: number,
  playerCount: number
): FlyDirection {
  if (playerCount <= 0) return "bottom";
  if (seat === viewerSeat) return "bottom";
  const steps = (((seat - viewerSeat) % playerCount) + playerCount) % playerCount;
  return getOpponentPosition(steps, playerCount - 1);
}

export interface SeatedPlayer<T> {
  player: T;
  seat: number;
}

export interface OpponentArrangement<T> {
  top: SeatedPlayer<T> | null;
  left: SeatedPlayer<T> | null;
  right: SeatedPlayer<T> | null;
}

/**
 * Bucket every non-viewer seat into the top / left / right slot. First seat to
 * claim a slot keeps it, matching the `.find(...)` lookups this replaces.
 */
export function arrangeOpponents<T>(
  players: readonly T[],
  viewerSeat: number
): OpponentArrangement<T> {
  const out: OpponentArrangement<T> = { top: null, left: null, right: null };
  for (let seat = 0; seat < players.length; seat++) {
    if (seat === viewerSeat) continue;
    const dir = seatDirection(seat, viewerSeat, players.length);
    if (dir === "bottom") continue;
    if (out[dir] === null) out[dir] = { player: players[seat], seat };
  }
  return out;
}

/** A seat's medal, and the smallest share of it the top seat's is drawn at (`TableLayout.stands`): what that seat was on the row of the score and the keys alone. */
const SEAT_DISC = 66;
export const TOP_SEAT_LEAST = 46 / SEAT_DISC;
/** How far a player recedes while they are reconnecting. */
export const SEAT_AWAY = 0.62;
/** How far off the medal the ring of a turn's clock stands. */
export const SEAT_RING = 5;
export function seatDisc(scale: number): number {
  return SEAT_DISC * keyScale(scale);
}
/** How large a seat's figure stands on its medal: the one across the table a little further off. */
export const SEAT_STATURE: Record<OpponentSide, number> = { left: 1.1, right: 1.1, top: 1 };
/** The widest and the tallest hat of the pictures `Figure` draws, from the medal's middle, and the eyes' foot under it, in medals for a stature of 1. */
const FIGURE_REACH = { half: 0.57, over: 1.13, stands: 0.29, eyes: 0.12 };
/** What a seat's figure covers of its medal and over it, whatever hat it wears: half its width, how far over the medal's middle, and how far under it the eyes end. */
export function figureReach(scale: number, side: OpponentSide, width = seatDisc(scale)): { half: number; over: number; eyes: number } {
  const tall = SEAT_STATURE[side];
  return { half: FIGURE_REACH.half * tall * width, over: (FIGURE_REACH.over * tall - FIGURE_REACH.stands) * width, eyes: FIGURE_REACH.eyes * width };
}
/** How much nearer the figure on move stands, and how much higher at most, in points of the furniture. */
const RISEN = { nearer: 0.04, up: 5 };
/** The most a side seat's figure on move rises. */
export const seatRise = (scale: number) => RISEN.up * keyScale(scale);
/** Where the figure on move stands from its place, scaled `s` about its medal's middle, its hat `rise` higher: a side one's edge beside the table's rim stays where it was. */
export function risenBy(scale: number, side: OpponentSide, rise: number, width?: number): { dx: number; dy: number; s: number } {
  const { half, over } = figureReach(scale, side, width);
  const out = { left: -1, top: 0, right: 1 }[side];
  return { dx: out * RISEN.nearer * half, dy: RISEN.nearer * over - rise, s: 1 + RISEN.nearer };
}
/** The last seconds on a seat's medal: how far past its side the bead stands, how far under its middle in shares of the medal, so that it covers no face, and its box. */
export const SEAT_SECONDS = { low: 0.32, out: 12, w: 28, h: 22 } as const;
/** The ring the viewer's own turn runs round GIOCA, and what it takes past the key. */
export const KEY_RING = { off: 1.5, stroke: 3.5, groove: 4.5 };
export const KEY_RING_REACH = KEY_RING.off + (KEY_RING.stroke + KEY_RING.groove) / 2;
/** The solid edge a slab stands on, and PASSA and GIOCA on theirs. */
export const SLAB_SIDE = 3;
export const KEY_SIDE = 5;

/**
 * A seat's two lines in points of the furniture, from its own middle: `name` with the count beside it, `mark` for a pass,
 * a reconnect or a seat left. A side seat's stand under the hand it holds, between the safe edge and the rim; the
 * top seat's stand on the top row, its mark going on from its name, and end `toKey` short of the corner.
 */
export const SEAT_LINE = {
  top: { x: 49, toKey: 12 },
  side: { name: 94.5, mark: 114.5 },
  bare: { name: 51, mark: 71 },
  nameH: 20,
  markH: 16,
} as const;
/** The count beside a seat's name. */
const SEAT_COUNT_GAP = 6;
export const SEAT_COUNT = { w: 23, h: 20, gap: SEAT_COUNT_GAP, last: { w: 26, h: 23 } } as const;
const SEAT_NAME_FS = 15;
/** The pair of heads before a partner's name: its box, and the air to the name. */
const PARTNER_GAP = 5;
export const PARTNER_MARK = { w: IconSize.m, gap: PARTNER_GAP } as const;

/** How a seat's name is set. */
export function seatNameSet(scale: number): { face: NoticeRun["face"]; size: number; tracking: number; upper: false } {
  return { face: "bold", size: Math.max(FontSize.sm, tableFontSize(SEAT_NAME_FS, keyScale(scale))), tracking: 0, upper: false };
}

/** The room a line of a seat's words has in window points, its middle at `y`. */
export interface SeatLine {
  left: number;
  right: number;
  /** The seat's own middle; null for the top seat, whose words start beside it. */
  centre: number | null;
  y: number;
  /** What became of the seat stands beside the name although the name has a middle: there is nothing free under it. */
  beside?: boolean;
}
/**
 * A watcher is handed a seat so the table has a bottom to draw from, but that
 * seat is a real player they are not, so every question of identity answers no
 * for them. Questions of *geometry* — which side a seat draws on — still use
 * `viewerSeat` raw, because a watcher's table is laid out from a seat all the
 * same. The `seat-identity` guard in config/eslint/guards.cjs pins that identity never asks directly.
 * A null `viewerSeat` is a watcher too, for callers handed a seat already nulled for one.
 */
export function viewerOwnsSeat(
  seat: number | null,
  viewerSeat: number | null,
  spectating = false
): boolean {
  return !spectating && viewerSeat !== null && seat === viewerSeat;
}
