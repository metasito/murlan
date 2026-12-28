// Pure layout math for StraightHand's card row (components/table/hand.tsx).
//
// JSX-free, runtime imports relative — docs/agents/checks.md, "Node's TypeScript loader".
import { HAND_NEAR_RATIO, INDEX_W, type HandCardSize } from "./cardFaceModel.ts";
import { HAND_CROP, HAND_ZONE_H, exchangeArrivalRise } from "./seatLayout.ts";
import { HAND_ARC, solveArc } from "./tableArc.ts";
import { TOUCH_TARGET_MIN } from "../lib/tokens.ts";

/**
 * The narrowest a card's strip may get, in points, whatever the card's size: the index floor below
 * scales with the card, so without this a smaller card would narrow the target with it unseen.
 * Under WCAG 2.5.8's 24 as an interim until the two-row hand (#2300).
 */
export const MIN_STRIP_PT = 16;

/**
 * The narrowest strip a card may show: its index column, rank over suit, and never under
 * `MIN_STRIP_PT`. Below it the row scrolls instead: a card hidden behind a scroll costs more than a
 * narrow strip, and a drag along the row picks cards without aiming at one (`StraightHand`'s slide).
 */
export function minReadableStep(cardW: number): number {
  return Math.max(cardW * INDEX_W, MIN_STRIP_PT);
}

/** The width of this hand's card on the viewer's own turn, whichever size `size` is. */
function nearCardW(size: HandCardSize): number {
  return (size.w * HAND_NEAR_RATIO) / size.reach;
}

/**
 * The floor a hand row steps at, in both of its sizes: the near card's. Held at the far card's,
 * a hand that fitted off turn would start scrolling the moment the turn came round.
 */
export function handStepFloor(size: HandCardSize): number {
  return minReadableStep(nearCardW(size));
}

/**
 * The size a hand of `n` is drawn at: smaller where that alone brings every card into its window, whichever
 * size it stands at. Never so small that a strip falls under `MIN_STRIP_PT`: there it keeps its size and scrolls.
 */
export function heldSize(size: HandCardSize, n: number, availW: number): HandCardSize {
  const near = nearCardW(size);
  const fit = availW / (near + handStepFloor(size) * Math.max(0, n - 1));
  if (fit >= 1 || near * fit * INDEX_W < MIN_STRIP_PT) return size;
  return { ...size, scale: size.scale * fit, laid: size.laid * fit, w: size.w * fit, h: size.h * fit };
}

/**
 * The room a hand of `n` fills. The near hand takes its share of `roomW`, and where that steps it
 * under a finger (`TOUCH_TARGET_MIN`) it reaches past the share for one, as far as `availW`, the
 * hard edge between the keys. The far hand is the same hand further away, so its room is the near
 * room scaled by the card: a fan that only grew its cards on the turn, and not its span, would
 * overlap harder as it came closer. The room shrinks with the count, so a card played never
 * stretches the hand wider. It leaves the keys beside it `KEY_AIR` more while its strips stay `EASY_STRIP` wide.
 */
export function handRoom(n: number, roomW: number, size: HandCardSize, availW: number): number {
  const finger = TOUCH_TARGET_MIN * Math.max(0, n - 1) + nearCardW(size);
  const within = Math.min(availW, Math.max(availW - 2 * KEY_AIR, EASY_STRIP * Math.max(0, n - 1) + nearCardW(size)));
  const near = Math.min(Math.max(roomW * HAND_NEAR_RATIO, finger), within);
  return (near * size.reach) / HAND_NEAR_RATIO;
}

const KEY_AIR = 8;
const EASY_STRIP = 38;

/**
 * The widest a hand ever steps, as a share of a card: past it the cards stop
 * overlapping enough to read as one held hand. It is the arc's own ratio,
 * taken from the arc rather than restated — the step and the curve it is laid
 * on have to agree about how wide the hand is.
 */
export const MAX_STEP_RATIO = HAND_ARC.stepRatio;

export interface HandLayout {
  /** Horizontal distance (px) between each card's left edge. */
  step: number;
  /** Total width (px) spanned by the row: left edge of card 0 to the right edge of the last card. */
  totalW: number;
  /**
   * True when `totalW` exceeds `availW`. The caller must let the row overflow
   * inside a scrollable container rather than clip it or shrink `step`.
   */
  scrollable: boolean;
}

/**
 * The hand fills `room` and then compresses inside it: more cards overlap
 * further, they do not reach wider. That is the whole shape of the thing — a
 * hand of five is not a hand of eighteen spread thin, and a full hand does
 * not push the seats off the edge of the felt.
 *
 * Two bounds, both on the step rather than on the span. `MAX_STEP_RATIO` stops
 * a short hand from fanning out into a row of separate cards, and
 * `floor` keeps every card's index in sight. `cardW` is the caller's own
 * already-scaled hand card width; past `availW` the caller must scroll rather
 * than clip.
 */
export function computeHandLayout(
  n: number,
  room: number,
  cardW: number,
  availW: number = room,
  floor: number = minReadableStep(cardW)
): HandLayout {
  if (n <= 1) {
    return { step: 0, totalW: cardW, scrollable: false };
  }
  const ideal = (Math.min(room, availW) - cardW) / (n - 1);
  const step = Math.min(Math.max(ideal, floor), cardW * MAX_STEP_RATIO);
  const totalW = step * (n - 1) + cardW;
  return { step, totalW, scrollable: totalW > availW + 1e-6 };
}

/**
 * The strip of card `i` that a tap belongs to, as a width from its own left
 * edge, `lefts` being the row's card lefts. Every card but the last is covered
 * from the next card's left on, so that strip is all of it a finger can reach;
 * taken from the lefts rather than the step, because the arc's projection moves
 * each left a fraction off the step and strips cut at the step would overlap.
 *
 * This is the hand's whole hit-testing rule, and it is here rather than in the
 * component because the platforms do not agree on what happens when a card's
 * ink overflows its strip: the web hit-tests the overflow and lets paint order
 * settle it, and UIKit does not hit-test outside a view's bounds at all. So the
 * card is drawn inside a box that takes no hits, and this decides the rest.
 */
export function hitWidth(i: number, lefts: readonly number[], cardW: number): number {
  return i === lefts.length - 1 ? cardW : lefts[i + 1] - lefts[i];
}

/**
 * Which slot a drawn card takes when the row holds one open for a card still
 * arriving. `undefined` means nothing is arriving.
 */
export function slotForCard(i: number, arrivingIndex: number | undefined): number {
  return arrivingIndex === undefined || i < arrivingIndex ? i : i + 1;
}

export const SELECT_TILT = -3;

/** The most a chosen card rises, as a share of its own height, where the table has room for it. */
export const LIFT_SHARE = 0.306;
/** How far under the screen's edge a chosen card's foot stays, for its gold edge and its tilted corner. */
const FOOT_HIDDEN = 0.05;
/** What a card's stock is lengthened by at a time, of its height: every count of cards wants another length, and a new one draws its shadow anew. */
const TAIL_STEP = 0.15;

/** How far a chosen card rises: `LIFT_SHARE` of its height, cut to the `room` it has, and never negative. */
export function chosenLift(cardH: number, room: number): number {
  return Math.min(cardH * LIFT_SHARE, Math.max(0, room));
}

/** The tilt a selected card is drawn with: reduced motion lifts it without tipping it. */
export function selectTilt(reduceMotion: boolean): number {
  "worklet";
  return reduceMotion ? 0 : SELECT_TILT;
}
/** Where a card the hand holds at `rot` goes, `up` along its own length: out of the fan the way it would be drawn from it. */
export function risen(up: number, rot: number): { dx: number; dy: number } {
  "worklet";
  const rad = (rot * Math.PI) / 180;
  return { dx: up * Math.sin(rad), dy: -up * Math.cos(rad) };
}

/** The gold edge round a chosen card, in points at the card's scale. */
export const CHOSEN_EDGE = 2.5;

/** How much bigger a card held out of the fan is drawn. */
export const HELD_SCALE = 1.06;

/** A drawn card's place in the row: `left`/`bottom` where it is placed, `shift` on to where it is drawn, `restX`/`restY` its centre at rest off the hand zone's centre. */
export interface CardPlace {
  left: number;
  bottom: number;
  rot: number;
  shift: number;
  hitW: number;
  restX: number;
  restY: number;
}

/** Where slot `i` of the whole hand puts a card, held or not. */
export function slotPlace(row: HandRow, i: number): CardPlace {
  "worklet";
  const { x, y, rot } = row.slots[i];
  const { w, h } = row.size;
  return { left: x, bottom: -y, rot, shift: 0, hitW: w, restX: x + row.left + w / 2, restY: row.base + y - h / 2 };
}

/** What a finger is resolved against: where each card is drawn, and the strip of it left of the next. */
export interface HandStrips {
  ids: string[];
  lefts: number[];
  widths: number[];
  tops: number[];
  rots: number[];
  /** How large each is drawn, where that is not its own size. */
  scales?: number[];
}

export interface HandRow {
  /** What its cards are drawn at: `heldSize`. */
  size: HandCardSize;
  step: number;
  totalW: number;
  scrollable: boolean;
  /** The row's own box: the whole row when it scrolls, or as much as `availW` allows. */
  width: number;
  /** The row's left edge at rest, off the hand zone's centre: centred on it, or overhanging both ends of its window when it scrolls. */
  left: number;
  /** How far the pan reaches either way. */
  panLimit: number;
  crop: number;
  visibleH: number;
  /** How far the middle card climbs above the end ones. */
  arcRise: number;
  /** What a tilted card hangs past the row's box, above and below. */
  tiltOverhang: number;
  /** Everything a card can occupy above the row's top edge. */
  topClearance: number;
  /** How far a chosen card's top rises: `chosenLift` of the room under `ceiling`. */
  lift: number;
  /** How much longer than its face a card's stock runs, under the screen's edge: a chosen one shows no foot at that rise. */
  tail: number;
  /** The most the row's cards and their tilt occupy above the hand window's floor, at rest. */
  reach: number;
  /** The row's baseline, off the hand zone's centre. */
  base: number;
  /** Where an exchange's flying card retires, above the row's baseline. */
  arrivalRise: number;
  /** The drawn cards, the held one left out, in order. */
  cards: CardPlace[];
  strips: HandStrips;
  /** How wide the slot is held open for the `held` cards; the rest close up by it, so the row stays as wide as it was. */
  gapW: number;
  /** Where each slot of the whole hand sits — where a released card is going. */
  slots: { x: number; y: number; rot: number }[];
}

/**
 * The whole hand row, from the hand and the room it is given. The row is stepped for every slot —
 * the cards and the one held open for `arriving` — and each card is placed where it sits in the
 * hand without that slot, its `shift` carrying it to where it is drawn: `left` is a plain style
 * and never animates (#650). `held` cards leave the fan, whose rest is arced as a hand without them
 * inside the same box, and nothing is held open while they are out.
 */
export function layoutHandRow(input: {
  /** The hand by id, held cards included. */
  ids: readonly string[];
  arriving?: number;
  held?: string | readonly string[] | null;
  size: HandCardSize;
  roomW: number;
  availW: number;
  /** `TableLayout.handCeiling`: how high above the hand window's floor a chosen card may reach. */
  ceiling: number;
  /** `TableLayout.handRaise`: how far that floor stands over the screen's edge. */
  raise?: number;
}): HandRow {
  const { ids, availW } = input;
  const n = ids.length;
  const held = input.held == null ? [] : typeof input.held === "string" ? [input.held] : input.held;
  const parting = held.length === 0 ? input.arriving : undefined;
  const slotCount = parting === undefined ? n : n + 1;
  const size = heldSize(input.size, slotCount, availW);
  const { w, h } = size;
  const { step, totalW, scrollable } = computeHandLayout(slotCount, handRoom(slotCount, input.roomW, size, availW), w, availW, handStepFloor(size));
  const solve = (count: number, room = totalW) =>
    solveArc(count, { budget: HAND_ARC, cardW: w, cardH: h, scale: size.scale, room, step });
  const full = solve(slotCount);
  const crop = h * HAND_CROP;
  const visibleH = h - crop;
  const arcRise = full.box.h - h;
  // A tilted card's box grows by `w·sin(a) + h·cos(a) − h`, half above and half below. The end
  // cards carry the most of the arc's tilt and a chosen one adds SELECT_TILT, so the worst case is
  // the two together.
  const overhang = (rot: number) => {
    const rad = ((Math.abs(rot) + Math.abs(SELECT_TILT)) * Math.PI) / 180;
    return (w * Math.sin(rad) + h * Math.cos(rad) - h) / 2;
  };
  const tiltOverhang = full.cards.reduce((m, at) => Math.max(m, overhang(at.rot)), 0);
  const baseOverFloor = arcRise / 2;
  const base = HAND_ZONE_H(size.restH) / 2 - baseOverFloor;
  const reach = baseOverFloor + full.cards.reduce((m, at) => Math.max(m, visibleH - at.y + overhang(at.rot)), 0);
  const foot = crop - baseOverFloor + full.cards.reduce((m, at) => Math.min(m, at.y), Infinity) - (input.raise ?? 0);
  const lift = chosenLift(h, input.ceiling - reach);
  const tail = Math.max(0, Math.ceil((lift - foot) / h / TAIL_STEP + FOOT_HIDDEN / TAIL_STEP - 1e-6)) * TAIL_STEP * h;
  const fanRise = arcRise + lift;
  const width = scrollable ? totalW : Math.min(totalW, availW);
  const mid = width / 2;
  const rest = ids.filter((id) => !held.includes(id));
  const gapW = held.length === 0 ? 0 : w + (held.length - 1) * step;
  const arc = rest.length === n ? full.cards : solve(rest.length, Math.max(w, totalW - gapW)).cards;
  const closed = parting === undefined ? full : solve(n);
  const arcLefts = arc.map((at) => at.x);
  const strips: HandStrips = { ids: rest, lefts: [], widths: [], tops: [], rots: [] };
  const cards = rest.map((id, i): CardPlace => {
    const slot = slotForCard(i, parting);
    const at = arc[slot] ?? arc[arc.length - 1];
    const home = closed.cards[ids.indexOf(id)] ?? at;
    const hitW = hitWidth(slot, arcLefts, w);
    strips.lefts.push(mid + at.x);
    strips.widths.push(hitW);
    strips.tops.push(home.y);
    strips.rots.push(home.rot);
    return {
      left: mid + home.x,
      bottom: -crop - home.y,
      rot: home.rot,
      shift: at.x - home.x,
      hitW,
      restX: home.x + w / 2,
      restY: base + crop + home.y - h / 2,
    };
  });
  return {
    size,
    step,
    totalW,
    scrollable,
    width,
    left: -mid,
    panLimit: Math.max(0, totalW - availW) / 2,
    crop,
    visibleH,
    arcRise,
    tiltOverhang,
    lift,
    tail,
    reach,
    topClearance: fanRise + tiltOverhang,
    base,
    // The resting face's height, not this hand's: the flight was solved against it whatever the turn.
    arrivalRise: exchangeArrivalRise(size.restH, arcRise / 2),
    cards,
    strips,
    gapW,
    slots: full.cards.map((at) => ({ x: mid + at.x, y: crop + at.y, rot: at.rot })),
  };
}

/**
 * Where a card's centre is drawn, off the hand zone's centre: its place, moved by the shift, lift
 * and tilt drawn on it, each read when its own axis is. At rest those are `place.shift`, 0 and 0.
 */
export function restingOrigin(
  place: CardPlace,
  drawn: { shift: () => number; lift: () => number; tilt: () => number }
): { readonly x: number; readonly y: number; readonly rot: number } {
  return {
    get x() {
      return place.restX + drawn.shift() + risen(-drawn.lift(), place.rot).dx;
    },
    get y() {
      return place.restY + risen(-drawn.lift(), place.rot).dy;
    },
    get rot() {
      return place.rot + drawn.tilt();
    },
  };
}

/**
 * How far back a card entering the row starts, from its place: `from` is off the row's centre and
 * the point an exchange's flying card retires to, which is where a descending card falls from and
 * the pile a dealt one flies from is measured against.
 */
export function entryOffset(row: HandRow, place: CardPlace, from: { dx: number; dy: number }): { dx: number; dy: number } {
  return {
    dx: row.width / 2 - place.left + from.dx,
    dy: row.size.h / 2 + place.bottom - row.arrivalRise + from.dy,
  };
}

/** How far a card still stands from its place, and how much bigger: `k` runs from 1, where the row took it from, to 0. */
export interface Refan {
  from: { dx: number; dy: number; s: number };
  k: number;
}

/** `strips` where the cards are drawn while a hand closes or opens around a change: a card on its way is pressed where it is seen. */
export function movingStrips(strips: HandStrips, refans: readonly Refan[], card: { w: number; h: number }): HandStrips {
  "worklet";
  if (refans.every((r) => r.k === 0)) return strips;
  const less = refans.map(({ from, k }) => (1 - from.s) * k);
  const lefts = strips.lefts.map((left, i) => left + refans[i].from.dx * refans[i].k + (less[i] * card.w) / 2);
  const tops = strips.tops.map((top, i) => top + refans[i].from.dy * refans[i].k + (less[i] * card.h) / 2);
  const widths = lefts.map((left, i) => {
    const whole = card.w * (1 - less[i]);
    return i === lefts.length - 1 ? whole : Math.min(whole, Math.max(0, lefts[i + 1] - left));
  });
  return { ...strips, lefts, tops, widths, scales: less.map((l) => 1 - l) };
}

/**
 * The index of the card seen under a finger at (`x`, `y`) in the row's own coordinates, or null for
 * the felt: the uppermost whose face is there, each lying as it is drawn, turned and scaled about its
 * centre. Below its foot a card goes on, as the screen's edge hides it. A `raised` one stands `lift`
 * higher along its own length, tipped by `tilt`, with `edge` round it, and keeps the place it rose from: tipping bares a
 * sliver of the card beneath, where the tap that chose it may have landed. A card in `gone` is
 * drawn elsewhere, and its place takes no tap.
 */
export function cardUnder(
  strips: HandStrips,
  x: number,
  y: number,
  card: { w: number; h: number },
  pose: { raised: readonly string[]; gone: readonly string[]; lift: number; tilt: number; edge: number }
): number | null {
  "worklet";
  const covers = (i: number, lift: number, tilt: number, edge: number) => {
    const half = (strips.scales?.[i] ?? 1) / 2;
    const up = risen(lift, strips.rots[i]);
    const rad = ((strips.rots[i] + tilt) * Math.PI) / 180;
    const dx = x - strips.lefts[i] - up.dx - card.w * half;
    const dy = y - strips.tops[i] - up.dy - card.h * half;
    const along = dx * Math.cos(rad) + dy * Math.sin(rad);
    return along >= -card.w * half - edge && along < card.w * half + edge && dy * Math.cos(rad) - dx * Math.sin(rad) >= -card.h * half - edge;
  };
  for (let i = strips.ids.length - 1; i >= 0; i--) {
    const id = strips.ids[i];
    if (covers(i, 0, 0, 0) || (pose.raised.includes(id) && covers(i, pose.lift, pose.tilt, pose.edge))) return pose.gone.includes(id) ? null : i;
  }
  return null;
}

/** Where a row of cards has a gap closing, or one opened: how many of its cards stand before each that went or came. None where both happened, or only the order changed. */
export function gapsBetween(was: readonly string[], now: readonly string[]): number[] {
  const [more, fewer] = was.length > now.length ? [was, now] : [now, was];
  const kept = new Set(fewer);
  if (more.length === fewer.length || fewer.some((id) => !more.includes(id))) return [];
  const gaps: number[] = [];
  let before = 0;
  for (const id of more) {
    if (kept.has(id)) before++;
    else gaps.push(more === was ? before : before + gaps.length);
  }
  return gaps;
}

/** How long card `i` waits before it moves: the hand closes from the gap outwards. */
const RIPPLE = { stepMs: 16, mostMs: 96 };
export function rippleMs(i: number, gaps: readonly number[]): number | null {
  if (gaps.length === 0) return null;
  const steps = Math.min(...gaps.map((at) => (i >= at ? i - at : at - 1 - i)));
  return Math.min(RIPPLE.mostMs, RIPPLE.stepMs * steps);
}
