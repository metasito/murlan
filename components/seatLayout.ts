// Seat and hand layout geometry for the shared game table.
//
// JSX-free, runtime imports relative — docs/agents/checks.md, "Node's TypeScript loader".

import { Spacing } from "../lib/tokens.ts";
import { tableFontSize } from "./cardFaceModel.ts";
import type { Align } from "./flexAlign.ts";
import type { NoticeRun } from "./table/noticeModel.ts";

// ─── Layout constants ─────────────────────────────────────────────────────────
//
// Both game screens are laid out around these, and changing one without the
// other silently breaks a screen — `tests/ui-rules/layoutConstantsPinned.test.ts` is what
// pins their values, except `SEAT_DISC` and `FAN_DRAWN_CARDS`, which
// `tests/ui-rules/tableLayout.test.ts` pins against the throw origin they also decide.
// The card dimensions belong to cardFaceModel.ts, which draws the
// card; the rest are defined here rather than in the components/table/ files
// that read them, so one module owns the number and the frame maths in
// tableFrame.ts can use it directly.

// The column a side seat's ring and label stand in. The prototype's own side
// seat measures 92 at scale 1; the fan leans out of the column by design.
export const SIDE_SECTION_W = 96;

// PASSA and GIOCA are square: they read as two keys either side of the hand
// rather than as two columns of it, which is what a card-height button was.
const ACTION_BTN = 64;
/** Just past the largest phone's scale: from here on a control grows slower than the cards, which need the width. */
const CONTROL_FULL_SCALE = 1.2;
const CONTROL_GROWTH_PAST = 0.5;
/** GIOCA's sub-label, under its word: two lines at most. */
export const KEY_SUB_FS = 10;
/** The hairline round a lit or soft key's face. */
export const KEY_BORDER = 1;
/** A comfortable thumb, in physical points — never `48 * scale`. */
export const ACTION_BTN_FLOOR = 48;
/** The least air under PASSA and GIOCA, in physical points: on a phone with no bottom inset they would sit on the glass. */
const KEY_EDGE_FLOOR = Spacing.sm;
/** How far above the window's foot the keys stand: the safe line, or the floor where the device reports none. */
export function keyFoot(bottomPad: number): number {
  return Math.max(bottomPad, KEY_EDGE_FLOOR);
}
/** Hand to button, and button to the edge of the play area. */
export const HAND_ZONE_GAP = 26;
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

/** The scale PASSA, GIOCA and the rail's knobs are drawn at: box, label, radius and ring all follow it, so none outgrows the box. */
export function keyScale(scale: number): number {
  return scale <= CONTROL_FULL_SCALE ? scale : CONTROL_FULL_SCALE + (scale - CONTROL_FULL_SCALE) * CONTROL_GROWTH_PAST;
}

/** What a length held flat on every phone grows by on a larger table. */
export function pastPhone(scale: number): number {
  return Math.max(1, scale / CONTROL_FULL_SCALE);
}

export function actionBtnSize(scale: number): number {
  return Math.max(ACTION_BTN_FLOOR, ACTION_BTN * keyScale(scale));
}

/** A HUD chip's own height. The chrome over the felt is two of these. */
export function CHIP_H(scale: number): number {
  return 23 * scale;
}
/**
 * The band the hand zone keeps above its row: what a chosen card rises into before it leaves the
 * zone. It is layout, not the lift: `chosenLift` (`handLayout.ts`) goes past it, into the room
 * `tableLayout` leaves under the pile, and sizing the zone to the full lift would move every other band.
 */
const HEADROOM_SHARE = 16 / 90;
export function handRowHeadroom(cardH: number): number {
  return cardH * HEADROOM_SHARE;
}

// ─── The hand's own band ──────────────────────────────────────────────────────
//
// The hand meets the device's bottom edge and is cropped by it, which buys the
// table height while making the cards bigger rather than smaller. The crop
// costs nothing: a card's index is at its top-left, and only the redundant
// upside-down copy at the foot is lost.

/**
 * How much of a hand card falls past the bottom edge. The prototype pushes the
 * hand `26 * s` below the safe line against a `90 * s` card, and that is what
 * takes the upside-down index at the card's foot out of the picture — a
 * shallower crop leaves it legible and the hand reads as floating rather than
 * as held.
 */
export const HAND_CROP = 26 / 90;

/**
 * The part of a hand card the player actually sees — which is also how tall
 * PASSA and GIOCA are, so the row still reads as one band. They are never
 * cropped themselves: they sit on the safe line, clear of the home indicator.
 */
export function handVisibleH(cardH: number): number {
  return cardH * (1 - HAND_CROP);
}

/**
 * The hand zone's own height. It runs to the device bottom rather than
 * stopping at the felt, so it carries the bottom safe pad itself: the buttons
 * sit above that line and the cards run past it.
 */
export function HAND_ZONE_H(cardH: number, bottomPad: number): number {
  return handVisibleH(cardH) + bottomPad + handRowHeadroom(cardH);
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
  bottomPad: number,
  rowRise: number
): number {
  return HAND_ZONE_H(cardH, bottomPad) / 2 - bottomPad - rowRise;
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

// ─── Seating ──────────────────────────────────────────────────────────────────

export type FlyDirection = "top" | "bottom" | "left" | "right";
export type OpponentSide = "top" | "left" | "right";

/**
 * Backs drawn in an opponent's fan. Not legibility: the step barely moves with
 * the count, because `fitSpread` takes the smaller of its width and rise
 * bounds and the width one keeps growing until about nineteen backs. What each
 * extra back past this many is, is another third-of-a-card sliver of the same
 * block carrying its own SVG subtree, re-rendered on every `game:state` — and
 * the seat's count badge is what carries the number.
 *
 * Here rather than beside the fan that draws it: `tests/e2e/seatFans.spec.ts`
 * is what proves the cap, and it cannot import the fan, which pulls in
 * react-native. A second copy in the spec would hold the same number and never
 * disagree with it.
 */
export const FAN_DRAWN_CARDS: Record<OpponentSide, number> = { top: 7, left: 5, right: 5 };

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

/** The seat disc's diameter at scale 1 (components/table/seats.tsx `SeatRing`). */
export const SEAT_DISC = 33;
export function drawnDisc(scale: number): number {
  return SEAT_DISC * scale;
}
/**
 * Ring to fan, the same on every seat (components/table/seats.tsx `SeatWho`).
 * A share of the table, like the ring and the fan it separates — a flat gap is
 * a tenth of the seat column on a phone and a twentieth of it on a tablet.
 */
export function seatGap(scale: number): number {
  return Spacing.slim * scale;
}
export const SEAT_NAME_LINE = 17;

/**
 * The band a seat's floating label needs above its ring: the name's own line,
 * the gap under it and the badge row, all four of `whoLabel`'s own lengths
 * (components/table/seats.tsx). A side seat's label runs inward rather than
 * upward and does not need this, but the top seat's does — drawn off the top
 * of the screen otherwise. The badge row keeps a HUD chip's height though its
 * marks are the shorter `.passo`: shrinking it would lift the top ring, which
 * the mockup specs measure.
 */
const SEAT_LABEL_GAP = Spacing.xxs;
const SEAT_LABEL_PAD = Spacing.xs;
export function seatLabelH(scale: number): number {
  return (SEAT_NAME_LINE + SEAT_LABEL_GAP + SEAT_LABEL_PAD) * scale + CHIP_H(scale);
}

/**
 * How far above the disc's top a seat's label holds the bottom of its name. A side seat's badge row
 * stands between the name and the disc, `height` tall, 0 when it shows none, so the name is lifted
 * clear of it; the top seat's name is already under the turn chip, so its badge stands beside the
 * disc (`seatBadgeSlot`) and the name stays. `rise` lifts both clear of a fan taller than the ring
 * (`seatLabelRise`).
 */
export function seatNameRise(place: OpponentSide, scale: number, height: number, rise: number): number {
  const base = SEAT_LABEL_PAD * scale + rise;
  return place !== "top" && height > 0 ? base + height + SEAT_LABEL_GAP * scale : base;
}

/**
 * The strip a seat's badge row is laid out in: `left` off the disc's left edge, `top` off the disc's
 * top edge (negative above it), `width` wider than any badge so the badge is never cut, and `align`
 * where in the strip it holds. `width` is the most the table leaves it inboard (`badgeRoom`), at most the strip. A side seat's runs inward from the disc under its name; the top
 * seat's stands to the disc's right, centred on its height.
 */
export function seatBadgeSlot(place: OpponentSide, scale: number, inset: number, height: number, rise: number, width: number): { left: number; top: number; width: number; align: Align } {
  const disc = drawnDisc(scale);
  const strip = Math.min(SEAT_BADGE_SLOT_W * scale, width);
  if (place === "top") return { left: disc + seatGap(scale), top: (disc - height) / 2, width: strip, align: "flex-start" };
  const anchor = seatAnchor(place);
  return { left: stripLeft(anchor, scale, inset, strip), top: -(SEAT_LABEL_PAD * scale + rise + height), width: strip, align: SEAT_LABEL_ALIGN[anchor] };
}

/** Wider than the widest badge in any locale at scale 1: `tests/ui-rules/tableRects.test.ts` holds each inside it. */
export const SEAT_BADGE_SLOT_W = 169;

/** A seat name's size at scale 1, before `tableFontSize`'s floor. */
const SEAT_NAME_FS = 11;

/** How a seat's name is set: the face, size, letter-spacing in points and case the label draws it in. */
export function seatNameSet(scale: number): { face: NoticeRun["face"]; size: number; tracking: number; upper: false } {
  return { face: "regular", size: tableFontSize(SEAT_NAME_FS, scale), tracking: 1.5, upper: false };
}

/**
 * Wide enough for a name the length of the longest the lobby deals in, at
 * `SEAT_NAME_FS` with its own tracking and the plate's padding either side.
 * At 70 the plate ellipsised "Besnik" to "BE…", which reads as a bug rather
 * than as a long name being trimmed.
 */
export const OPP_LABEL_MAX_W = 104 + Spacing.xs * 2;
/**
 * …and what a side seat gets, in points on every phone and grown by `pastPhone` on a larger table.
 *
 * Wider than `SIDE_SECTION_W`, and not derived from it. The plate leans inward
 * over the felt the way the fan does (`SEAT_LABEL_ALIGN`), so the column is not its
 * bound — while the floor above is real: at 80 this ellipsises "Besnik".
 */
const SIDE_LABEL_MAX_W = 114;

/** Which way a seat's label hangs from its disc: the top seat's centres, a side seat's is pinned to its disc's outer edge. */
export type SeatAnchor = "centre" | "left" | "right";

export function seatAnchor(side: OpponentSide): SeatAnchor {
  return side === "top" ? "centre" : side;
}

/** Where a seat's label holds its name and badges: a side seat's run inwards from its disc, into the felt, not outwards past its own edge. */
export const SEAT_LABEL_ALIGN: Record<SeatAnchor, Align> = { centre: "center", left: "flex-start", right: "flex-end" };

/** The width of a seat's floating label, which caps its name. */
export function seatLabelW(anchor: SeatAnchor, scale: number): number {
  return anchor === "centre" ? OPP_LABEL_MAX_W * scale : SIDE_LABEL_MAX_W * pastPhone(scale);
}

/** The label's left edge from its disc's: centred on the disc, or flush with the edge `anchor` names and `inset` in from it. */
export function seatLabelLeft(anchor: SeatAnchor, scale: number, inset: number): number {
  return stripLeft(anchor, scale, inset, seatLabelW(anchor, scale));
}

function stripLeft(anchor: SeatAnchor, scale: number, inset: number, labelW: number): number {
  const disc = drawnDisc(scale);
  return anchor === "centre" ? (disc - labelW) / 2 : anchor === "left" ? inset : disc - labelW - inset;
}

/**
 * A watcher is handed a seat so the table has a bottom to draw from, but that
 * seat is a real player they are not, so every question of identity answers no
 * for them. Questions of *geometry* — which side a seat draws on — still use
 * `viewerSeat` raw, because a watcher's table is laid out from a seat all the
 * same. The `seat-identity` guard in eslint.guards.cjs pins that identity never asks directly.
 * A null `viewerSeat` is a watcher too, for callers handed a seat already nulled for one.
 */
export function viewerOwnsSeat(
  seat: number | null,
  viewerSeat: number | null,
  spectating = false
): boolean {
  return !spectating && viewerSeat !== null && seat === viewerSeat;
}
