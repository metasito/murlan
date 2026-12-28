import React, { startTransition, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { Platform, View, StyleSheet } from "react-native";
import { GestureDetector } from "react-native-gesture-handler";
import { scheduleOnRN, scheduleOnUI } from "react-native-worklets";
import { EmptyHandLine } from "./notices/tableLines";
import Animated, {
  useAnimatedReaction,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
  withSequence,
  cancelAnimation,
  Easing,
  ReduceMotion,
  type DerivedValue,
  type SharedValue,
  withDelay,
} from "react-native-reanimated";
import { CardView, PRESS_RISE, PRESS_TILT } from "@/components/CardView";
import { Colors, FeltGradients, Layer, Hold, Motion, motionMs, Shadow, Spacing, TableLook, withAlpha } from "@/lib/theme";
import { usePrefersReducedMotion } from "@/lib/accessibility";
import { uiFeedback } from "@/lib/device/feedback";
import { inPixels, useOwnedValue } from "@/lib/motion";
import { useTranslation } from "@/lib/i18n";
import type { Card } from "@/lib/game/gameEngine";
import { CHOSEN_EDGE, gapsBetween, risen, rippleMs, selectTilt, entryOffset, layoutHandRow, restingOrigin, slotPlace, type CardPlace } from "@/components/handLayout";
import { lendBack } from "@/components/handOrder";
import { byId, propsEqualExcept, shallowEqual } from "@/lib/memo";
import type { HandSelection } from "./useSelection";
import type { SettledSelection } from "./selectionLeaves";
import { a11yHidden, a11yShortcuts, a11yToolbar } from "@/lib/a11y";
import { KEY_SHORTCUTS } from "./tableKeys";
import { HAND_CARD } from "@/lib/focus";
import { useTableKeys } from "./useTableKeys";
import { DEAL_FLIGHT_MS, dealLeaveMs, dealOpensMs } from "@/lib/timeline/dealTimeline";
import { clipOverflow, webDeps } from "@/lib/platform";
import { dealGlide, handDealArc, handGathered, handTurn, handTurnMs } from "@/components/table/dealPose";
import { useCloth } from "@/components/table/cloth";
import { CARD_BACK_H, CARD_BACK_W, CARD_H, CARD_W, cardRadius, FIELD_SCALE, handCardSize, type HandCardSize } from "@/components/cardFaceModel";
import { CardMark } from "@/components/CardMark";
import type { CardFrom } from "@/components/flightPose";
import { readHandArrival } from "@/components/table/exchangeModel";
import type { ExchangeStages } from "@/components/table/exchangeModel";
import { useSameCards } from "@/components/useSameCards";
import type { ExchangeAnnounceData } from "@/lib/game/sharedGameFlow";
import { designRect, handCard, panShown, type Felt, type HandPlace, type TableMotion } from "./cardRects";
import { useCardRect, useCardTable, type CardTable } from "./useCardRects";
import { carriedPose, carriedShadow, homeOf, NO_OFFSET, playLine, type CardPose } from "./handCarry";
import { useCarries, useHandDrag, type Carry, type HandPlay, type Held } from "./useHandDrag";
import { HandLight, type HandRise } from "./handLight";
import { litFan } from "./handLightModel";
import { clamp01 } from "@/lib/timeline/easing";
import { evenly } from "@/lib/evenly";

/**
 * The viewer's hand as the table draws it while a exchanged card is on its way in or out.
 *
 * Held back at display rather than by deferring the state: online the state is
 * the server's, and freezing a whole snapshot for the length of a phase would
 * swallow every other thing that arrives in that window. Arranged first and
 * filtered second, so the card lands in the place the player arranged for it
 * instead of re-entering an order computed without it.
 */
export function useHandArrival(input: {
  hand: Card[];
  /** The engine's order and the player's, which place a lent card back in its arranged slot. */
  sorted: Card[];
  order: readonly string[];
  announced: ExchangeAnnounceData | null;
  stages: ExchangeStages;
  viewerSeat: number | null;
}): { handOnTable: Card[]; holding: boolean; leavingId?: string; arrivingIndex?: number; descendingId?: string; receivedId?: string } {
  const first = readHandArrival(input);
  const lent = first.lent;
  const hand = lent ? lendBack(input.sorted, lent, input.order) : input.hand;
  const { withheldIds, arrivingIndex, descendingId, receivedId } = lent ? readHandArrival({ ...input, hand }) : first;
  const handOnTable = useSameCards(withheldIds.length === 0 ? hand : hand.filter((c) => !withheldIds.includes(c.id)));
  return { handOnTable, holding: withheldIds.length > 0 || lent !== undefined, leavingId: first.leavingId, arrivingIndex, descendingId, receivedId };
}

// ─── CardItem ─────────────────────────────────────────────────────────────────
//
// `onActivate` takes the card id rather than a bound zero-arg callback, so the
// caller passes one unchanged reference for every card and CardItem binds its
// own id once. CardView then sees a new `onActivate` only when this card's id or
// the callback changes — not when some other card's selection does.
const DESCEND_EASING = Easing.bezier(0.2, 0.85, 0.3, 1);
export const REFAN_EASING = Easing.bezier(0.22, 1, 0.36, 1);
const RESIZE_EASING = Easing.inOut(Easing.quad);
const RISE_EASING = Easing.out(Easing.quad);
// The exchange's two states. Colour cannot be the only channel that carries
// them, and it is not: the ungiveable card recedes under a veil, which is
// luminance and survives a monochrome screen, while the giveable one glows,
// which is light against none.
//
// Neither of them *moves*, and neither leaves the fan's own order: a giveable
// card lifted over its neighbour hides that neighbour's index. An earlier mockup's option A
// lifted the giveable card, and a lift reads well on a mockup of six evenly
// spaced ones. In the fan it splits the row into a high half and a low half
// with a step between them, and a hand that is not level reads as broken rather
// than as sorted (reported 2026-08-31, twice).
//
// The dim is laid *over* the card rather than taken out of the card's own
// opacity. A fan overlaps by design, so a translucent card is one the cards
// behind it show through: six of them together read as a rendering fault
// rather than as six cards that cannot be given, and the felt shows through
// the lot. An opaque veil recedes the card and stacks with nothing.
// In the darkest of its own cloth, never black: that greys white paper.
const shadeOf = (cloth: keyof typeof FeltGradients) => FeltGradients[cloth][4];
const UNGIVEABLE_DIM = 0.42;
const REFUSED_NUDGE = 4;
const RECEIVED_EDGE_W = 2;
// The giveable halo: a flat fill behind the card, wider than it by a fixed
// rim, never painted on the card's own face — a fan exposes only a sliver of
// most cards in the run, mostly the top-left index, and that is the one thing
// the marker must never sit on top of.
//
// The rim is flat rather than blurred: a blurred glow's radius fans out in a
// full circle at a corner and only a thin line along a straight edge, so
// wherever the fan's overlap leaves just a corner exposed it reads as a
// brighter smear than the rest of the run (reported 2026-09-02, iOS). A flat
// fill has no radius to concentrate — every exposed sliver, corner or edge,
// shows the same rim.

// ─── Reordering (#531) ────────────────────────────────────────────────────────
//
// A press already selects and a press on the confirm already plays, so the hold
// is the one gesture left that neither can be mistaken for: `useHandDrag`.
/**
 * On the web a touch counts only while it is over the view the gesture is on, up to the move that starts the drag; a
 * phone follows it anywhere once it is down. So there the view reaches far past the cards, and only they take a press.
 */
const GRAB_WIDE = Platform.OS === "web";
const NO_GRAB = { x: 0, y: 0 };
const MOVE_LEFT = "moveCardLeft";
const MOVE_RIGHT = "moveCardRight";
/** Directly over the card it dims, so it is derived from its band rather than guessed. */
const VEIL_Z = Layer.table + 1;
/** The halo sits behind the card, on the same step the selection bloom does. */
const GIVEABLE_HALO_Z = Layer.felt;
/** How far past the card's own edge the halo's rim shows. */
const GIVEABLE_HALO_PAD = 2;

/**
 * Past every card's own `zIndex`, which is its index in a hand of at most 18.
 */
const HELD_Z = Layer.held;
/** How far under itself a card at its full height throws its shadow, of its own height: the box that casts it is that much shorter, since a `boxShadow` leaves its own box unpainted. */
const SHADOW_FALL = 0.12;
/** Two places a view cannot be told apart at, in points: a card put down is where its slot is but for rounding. */
const SAME_PLACE = 0.01;
/** A length of the row's own, on a card laid out at another size: the same at every size but for rounding, which would count as a change. */
const laidOut = (points: number, stand: number) => Math.round(points / stand / SAME_PLACE) * SAME_PLACE;

interface CardItemProps {
  card: Card;
  /** The selection, which this card's accessible state follows by its own membership. */
  store: SettledSelection;
  /** Where the row puts it, the shift to where it is drawn included: a resize carries the card in from the last one. */
  place: CardPlace;
  /**
   * The box it is seen at, `size.scale`; CardView lays it out at `size.laid`. A spectated hand draws backs, which are their own
   * aspect, and the row's arc is solved against whichever of the two CardView will draw.
   */
  size: HandCardSize;
  /** How it comes into the row, read once at mount; null for a card that simply appears in place. */
  entry: CardEntry | null;
  onActivate: (id: string) => void;
  /** The selection on the UI thread, which the lift, tilt and glow follow. */
  shown: DerivedValue<string[]>;
  /** The card under a finger that has not yet lifted. */
  pressed: SharedValue<string | null>;
  /** `pressSide` of that finger. */
  pressAt: SharedValue<number>;
  /** What a drag does to this card. */
  carry: Carry;
  /** Out of the hand, and drawn over it in this order. */
  held: HeldCard | null;
  disabled: boolean;
  zIndex: number;
  /** Draw the back — the hand belongs to someone else. */
  faceDown?: boolean;
  /**
   * Whether this card may be given, during an exchange. `undefined` outside
   * one — which is not the same as `false`, and is why this is not a boolean:
   * an ordinary hand has no ungiveable cards, it has no exchange.
   */
  giveable?: boolean;
  /** What a tap does, when it is not "play this card". */
  hint?: string;
  /**
   * Set only on the card the opening play must include, so a device flow can
   * name it instead of counting to it. Maestro's `index` sorts by position, and
   * the arc puts the outermost card a pixel below its neighbours — enough to
   * sort it last (#757).
   */
  isStartCard: boolean;
  /** Marked as the one the opening play must hold, until it is chosen: `isStartCard`, once the deal is down. */
  opens: boolean;
  /** The drag's discrete equivalents, for assistive technology (WCAG 2.5.7). */
  a11yActions?: { name: string; label?: string }[];
  /** Bound to this card's own id, the way `onPress` is. */
  onMove?: (id: string, action: string) => void;
  /** Hands the hand this card's drawn lift, tilt, shift and part in a drag, for a throw that leaves mid-lift. */
  onDrawn?: (id: string, drawn: DrawnCard) => void;
  /** Just received in an exchange: it glows for `Motion.exchange.highlight`. */
  received?: boolean;
  /** The card the exchange gave this seat, edged in gold until the first play. */
  marked?: boolean;
  /** Counts the refused taps this card has taken; each one is a nudge. */
  nudge?: number;
  /** Ids drawn by an exchange flier instead, set on the UI thread on the frame it shows. */
  hidden?: SharedValue<string[]>;
  rejectX?: SharedValue<number>;
  rects?: HandRects;
  /** How far it rises when chosen: the row's `lift`. */
  lift: number;
  /** `HandRow.tail`, or none while it is in the air. */
  tail: number;
  /** Nothing to do with it now: a shade darker. */
  unlit: boolean;
  /** How long it waits to close a gap in the row, or to open one; null where none is. */
  waitMs: number | null;
  /** Which gap that is, by count: a card waits for each only once, and later changes of its place or size are none of it. */
  gapNth: number;
  /** The row says when it grows, and not its new size. */
  holds: boolean;
  /** Whether Tab lands here: one card of the row holds the stop. */
  tabStop: boolean | undefined;
  /** The clock of a hand turning over from its backs, while it does. */
  turns?: SharedValue<number>;
}

interface HeldCard {
  order: number;
  /** Out of the row, which has closed behind it: not one of the hand's cards until it is put down. */
  out: boolean;
  /** Whether letting go now would play it; absent where nothing can be played. */
  armed: SharedValue<boolean> | undefined;
}

interface DrawnCard { liftY: SharedValue<number>; tilt: SharedValue<number>; shift: SharedValue<number>; homeAt: SharedValue<{ dx: number; dy: number }>; carry: Carry }

type Delta = { dx: number; dy: number };

/**
 * `from` leads back to where the card comes from. A dealt card flies from the pile on the deal's
 * clock, `onDealt` given its landing point in design points; a descending one is the exchange's
 * arrival, over `Motion.exchange.descend`.
 */
type CardEntry =
  | { kind: "deal"; clock: SharedValue<number>; leaveMs: number; opensMs: number; from: Delta; onDealt: (x: number, y: number) => void }
  | { kind: "descend"; from: Delta };

/** What a card's pose reads on the UI thread, each value handed in by the worklet that follows it. */
interface PoseInputs { descent: number; arc: number; tilt: number; press: number; tip: number; shift: number; lift: number; gone: boolean }

/** The deal under way, on its own clock: `pile` is where it flies from, off the hand zone's centre. */
export interface HandDeal { offsetMs: number; /** The longest hand dealt. */ rounds: number; clock: SharedValue<number>; pile: { dx: number; dy: number }; onDealt: (x: number, y: number) => void }

/** The registry apart from the place: a mapper reading it would re-run on its own every write. */
interface HandRects {
  table: CardTable;
  place: HandPlace & { felt: Felt; pan: SharedValue<number>; panLimit: number; motion: SharedValue<TableMotion> };
}

function CardItemBase({
  card,
  store,
  place,
  size,
  entry,
  onActivate,
  shown,
  pressed,
  pressAt,
  carry,
  held,
  disabled,
  zIndex,
  isStartCard,
  opens,
  faceDown = false,
  giveable,
  hint,
  a11yActions,
  onMove,
  onDrawn,
  received = false,
  marked = false,
  nudge = 0,
  hidden,
  rejectX,
  rects,
  lift,
  tail,
  unlit,
  tabStop,
  turns,
  waitMs,
  gapNth,
  holds,
}: CardItemProps) {
  const { left, bottom, rot: arcRot, shift: shiftX, hitW, restX, restY } = place;
  const { w: cardW, h: cardH } = size;
  /** What it is drawn at of the box it is laid out in. */
  const stand = size.scale / size.laid;
  const boxW = faceDown ? CARD_BACK_W(size.laid) : CARD_W(size.laid);
  const boxH = faceDown ? CARD_BACK_H(size.laid) : CARD_H(size.laid);
  const stock = laidOut(tail, stand);
  const reduceMotion = usePrefersReducedMotion();
  const halo = useSharedValue(0);
  useEffect(() => {
    if (!received) return;
    const edge = Motion.duration.tap;
    const to = (value: number, duration: number) => withTiming(value, { duration, reduceMotion: ReduceMotion.Never });
    halo.value = withSequence(
      ReduceMotion.Never,
      to(1, edge),
      to(1, Motion.exchange.highlight - 2 * edge),
      to(0, edge)
    );
    return () => cancelAnimation(halo);
  }, [received, halo]);
  const haloStyle = useAnimatedStyle(() => ({ opacity: halo.value }));
  const nudgeX = useSharedValue(0);
  useEffect(() => {
    if (nudge === 0 || reduceMotion) return;
    const leg = Motion.duration.tap;
    nudgeX.value = withSequence(
      withTiming(REFUSED_NUDGE, { duration: leg }),
      withTiming(-REFUSED_NUDGE, { duration: leg }),
      withTiming(REFUSED_NUDGE, { duration: leg }),
      withTiming(0, { duration: leg })
    );
    return () => cancelAnimation(nudgeX);
  }, [nudge, reduceMotion, nudgeX]);
  const selectLift = -lift;
  const liftY = useOwnedValue(0);
  const tilt = useOwnedValue(0);
  const glow = useOwnedValue(0);
  const exchangeState = useOwnedValue(0);
  const [mounted] = useState(entry);
  const dealing = useOwnedValue(mounted?.kind === "descend" && !reduceMotion ? 1 : 0);
  // Reduced motion ends the deal's clock, so a card still waiting on it would never be shown.
  const dealt = mounted?.kind === "deal" && !reduceMotion ? mounted : undefined;
  const dealClock = dealt?.clock;
  const onDealt = dealt?.onDealt;
  // One object for the card's life: a worklet capturing a fresh one each render would be rebuilt each render.
  const arrival = useMemo(() => ({ from: mounted?.from ?? NO_OFFSET, leaveMs: dealt ? dealt.leaveMs : -1, opensMs: dealt?.opensMs ?? 0 }), [mounted, dealt]);
  const shift = useOwnedValue(shiftX);

  // The gap is not an effect laid over the fan; it is the fan, laid out around
  // a slot. It has to open and close continuously, though, or the cards jump
  // between two arrangements while the finger is still between them.
  useEffect(() => {
    shift.set(withTiming(shiftX, { duration: motionMs("shift", reduceMotion), reduceMotion: ReduceMotion.Never }));
  }, [shiftX, reduceMotion, shift]);

  useEffect(() => {
    if (dealing.value === 0) return;
    dealing.set(withTiming(0, { duration: Motion.exchange.descend, easing: DESCEND_EASING, reduceMotion: ReduceMotion.System }));
  }, [dealing]);

  const press = useOwnedValue(0);
  const tip = useSharedValue(0);
  const posed = useSharedValue("");
  const pressPosed = useSharedValue("");
  const cardId = card.id;
  const isSelected = useSyncExternalStore(store.subscribe, () => store.get().ids.includes(cardId));
  // Drawn from the first time it is chosen, and on while it goes out.
  const [edged, setEdged] = useState(isSelected);
  if (isSelected && !edged) setEdged(true);
  // Keyed on every input, not on the selection's edge: a reaction keeps its previous value across a
  // change of dependencies, so a turn that resizes the card would otherwise leave the lift behind.
  useAnimatedReaction(
    () => shown.value.includes(cardId),
    (on) => {
      const key = `${on}|${selectLift}|${reduceMotion}`;
      if (key === posed.value) return;
      const first = posed.value === "";
      posed.value = key;
      if (first && !on) return;
      glow.set(withTiming(on ? 1 : 0, { duration: Motion.duration.tap }));
      if (reduceMotion) {
        liftY.set(withTiming(on ? selectLift : 0, { duration: Motion.duration.tap }));
        tilt.set(0);
        return;
      }
      liftY.set(withSpring(on ? selectLift : 0, Motion.spring.pickup));
      tilt.set(withSpring(on ? selectTilt(false) : 0, Motion.spring.pickup));
    },
    webDeps([reduceMotion, selectLift])
  );
  useAnimatedReaction(
    () => pressed.value === cardId,
    (on) => {
      const key = `${on}|${reduceMotion}`;
      if (key === pressPosed.value) return;
      const first = pressPosed.value === "";
      pressPosed.value = key;
      if (first && !on) return;
      if (on) tip.set(pressAt.value);
      if (reduceMotion) press.set(on ? 1 : 0);
      else press.set(withSpring(on ? 1 : 0, on ? Motion.spring.pickup : Motion.spring.land));
    },
    webDeps([reduceMotion])
  );

  // -1 shaded, 0 untouched, +1 lit. One value rather than
  // two so a card cannot briefly be in both states as the phase turns on.
  const exchangeTarget = giveable === undefined ? 0 : giveable ? 1 : -1;
  useEffect(() => {
    exchangeState.set(
      reduceMotion ? withTiming(exchangeTarget, { duration: Motion.duration.tap }) : withSpring(exchangeTarget, Motion.spring.land)
    );
  }, [exchangeTarget, reduceMotion, exchangeState]);

  const { dx: homeX, dy: homeY } = homeOf(place, cardH);
  const homeAt = useSharedValue({ dx: homeX, dy: homeY });
  useLayoutEffect(() => {
    homeAt.set({ dx: homeX, dy: homeY });
  }, [homeAt, homeX, homeY]);

  useEffect(() => {
    onDrawn?.(card.id, { liftY, tilt, shift, homeAt, carry });
  }, [onDrawn, card.id, liftY, tilt, shift, homeAt, carry]);

  // A shared value set in the commit, not a captured prop: a restyled worklet reaches the view only after
  // paint, so a re-arced card would draw its old turn for a frame beside its new place.
  const arcTilt = useSharedValue(arcRot);
  useLayoutEffect(() => {
    arcTilt.set(arcRot);
  }, [arcTilt, arcRot]);
  const stands = useSharedValue(stand);
  useLayoutEffect(() => {
    stands.set(stand);
  }, [stands, stand]);
  const { by, hold, lean, land, refan } = carry;
  const { from: resizeFrom, k: resizing } = refan;
  // A card the hand has held before mounts in its place, not where the last drag left it.
  // Reanimated keeps driving a value past unmount, and one that arrived would still commit its drop.
  useLayoutEffect(() => {
    by.set(0);
    land.set(NO_OFFSET);
    resizing.set(0);
    return () => {
      cancelAnimation(by);
      cancelAnimation(lean);
      cancelAnimation(resizing);
    };
  }, [by, lean, land, resizing]);
  const isHeld = held !== null;
  const restRef = useRef({ x: restX, y: restY, w: cardW, gapNth });
  useLayoutEffect(() => {
    const placed = restRef.current;
    restRef.current = { x: restX, y: restY, w: cardW, gapNth };
    const wait = placed.gapNth === gapNth ? null : waitMs;
    const put = isHeld ? NO_OFFSET : land.get();
    if (put.dx !== 0 || put.dy !== 0 || put.rot !== 0) land.set(NO_OFFSET);
    const was = { x: placed.x + put.dx, y: placed.y + put.dy, w: placed.w };
    if (was.w === cardW && Math.abs(was.x - restX) < SAME_PLACE && Math.abs(was.y - restY) < SAME_PLACE) return;
    const [from, k] = [resizeFrom.get(), resizing.get()];
    const drawnSize = ((1 + (from.s - 1) * k) * was.w) / cardW;
    resizeFrom.set({ dx: was.x + from.dx * k - restX, dy: was.y + from.dy * k - restY, s: drawnSize });
    resizing.set(1);
    // The hand shrinks as its turn goes with the card: that closes the gap, and is no resizing by itself.
    const resized = was.w !== cardW && wait === null;
    const [step, easing] = !resized ? (["refan", REFAN_EASING] as const) : cardW > was.w ? (["handRise", RISE_EASING] as const) : (["handResize", RESIZE_EASING] as const);
    if (step === "handRise" && holds && !reduceMotion && drawnSize < 1) return;
    const moves = withTiming(0, { duration: motionMs(step, reduceMotion), easing, reduceMotion: ReduceMotion.Never });
    resizing.set(reduceMotion || !wait ? moves : withDelay(wait, moves, ReduceMotion.Never));
  }, [restX, restY, cardW, isHeld, land, reduceMotion, waitMs, gapNth, holds, resizeFrom, resizing]);
  // Handed the values rather than reading them: a worklet follows only the shared values it reads itself, never those a helper it calls reads.
  const poseOf = (e: typeof arrival, s: PoseInputs, now: number) => {
    "worklet";
    const restRot = s.arc + s.tilt - s.press * s.tip * PRESS_TILT;
    const { dx: ahead, dy: ty } = risen(-s.lift - s.press * PRESS_RISE, s.arc);
    if (e.leaveMs >= 0) {
      const t = dealGlide(clamp01((now - e.leaveMs) / DEAL_FLIGHT_MS));
      const shut = handGathered(now - e.opensMs);
      const a = handDealArc(t, restRot * (1 - shut));
      return {
        opacity: s.gone || now < e.leaveMs ? 0 : 1,
        tx: e.from.dx * (1 - t * (1 - shut)) + s.shift + ahead,
        ty: ty + e.from.dy * (1 - t) - a.lift,
        rot: a.rot,
        scale: a.scale,
      };
    }
    return { opacity: s.gone ? 0 : 1, tx: e.from.dx * s.descent + s.shift + ahead, ty: ty + e.from.dy * s.descent, rot: restRot * (1 - s.descent), scale: 1 };
  };
  const resized = (p: ReturnType<typeof poseOf>, from: { dx: number; dy: number; s: number }, share: number) => {
    "worklet";
    // The hand comes nearer so slowly that by pixels it would be seen to stop between two.
    const k = from.s < 1 ? share : inPixels(share, Math.max(Math.abs(from.dx), Math.abs(from.dy), (Math.abs(from.s - 1) * cardH) / 2));
    return { ...p, tx: p.tx + from.dx * k, ty: p.ty + from.dy * k, scale: p.scale * (1 + (from.s - 1) * k) };
  };
  const aStyle = useAnimatedStyle(() => {
    const posed = poseOf(arrival, { descent: dealing.value, arc: arcTilt.value, tilt: tilt.value, press: press.value, tip: tip.value, shift: shift.value, lift: liftY.value, gone: !!hidden?.value.includes(cardId) }, dealClock ? dealClock.value : 0);
    const p = carriedPose(resized(posed, resizeFrom.value, resizing.value), homeAt.value, { by: by.value, hold: hold.value, lean: lean.value, land: land.value });
    const transform = [{ translateX: p.tx + nudgeX.value + (rejectX ? rejectX.value * glow.value : 0) }, { translateY: p.ty }, { rotate: `${p.rot}deg` }, ...evenly(p.scale * stands.value)];
    return { opacity: posed.opacity, transform: turns ? [...transform, { scaleX: handTurn(turns.value, zIndex).width }] : transform };
  });
  const registryPlace = rects?.place;
  const rectOf = (p: CardPose, liftNow: number, glowNow: number, panNow: number, motionNow: TableMotion) => {
    "worklet";
    if (!registryPlace) return null;
    const card = { left, bottom, w: cardW, h: cardH, tail: stock * stand, tx: p.tx, ty: p.ty, rot: p.rot, scale: p.scale, back: faceDown, lift: liftNow, glow: glowNow };
    return designRect(handCard(registryPlace, card, panShown(panNow, registryPlace.panLimit)), registryPlace.felt, motionNow);
  };
  useCardRect(
    rects?.table ?? null,
    `hand:${cardId}`,
    true,
    [dealing, arcTilt, tilt, press, shift, liftY, hidden, dealClock, resizeFrom, resizing, glow, registryPlace, tip, homeAt, by, hold, lean, land],
    () => {
      "worklet";
      const posed = poseOf(arrival, { descent: dealing.value, arc: arcTilt.value, tilt: tilt.value, press: press.value, tip: tip.value, shift: shift.value, lift: liftY.value, gone: !!hidden?.value.includes(cardId) }, dealClock ? dealClock.value : 0);
      if (!registryPlace || posed.opacity <= 0) return null;
      const p = carriedPose(resized(posed, resizeFrom.value, resizing.value), homeAt.value, { by: by.value, hold: hold.value, lean: lean.value, land: land.value });
      return rectOf(p, Math.max(liftY.value / selectLift, by.value), glow.value, registryPlace.pan.value, registryPlace.motion.value);
    }
  );
  useAnimatedReaction(
    () => (dealClock ? dealClock.value : -1),
    (now, prev) => {
      const landAt = arrival.leaveMs + DEAL_FLIGHT_MS;
      if (!onDealt || !registryPlace || prev === null || prev >= landAt || now < landAt) return;
      const p = poseOf(arrival, { descent: dealing.value, arc: arcTilt.value, tilt: tilt.value, press: press.value, tip: tip.value, shift: shift.value, lift: liftY.value, gone: false }, now);
      const r = rectOf(p, liftY.value / selectLift, glow.value, registryPlace.pan.value, registryPlace.motion.value);
      if (r) scheduleOnRN(onDealt, r.x, r.y);
    }
  );

  const giveableStyle = useAnimatedStyle(() => ({
    opacity: Math.max(0, exchangeState.value),
  }));

  const glowStyle = useAnimatedStyle(() => ({ opacity: glow.value }));

  const veilStyle = useAnimatedStyle(() => ({ opacity: Math.max(0, -exchangeState.value) }));

  // Every turn and every play makes these two anew, and none of it is drawn.
  const latest = useRef({ onActivate, onMove });
  useLayoutEffect(() => {
    latest.current = { onActivate, onMove };
  }, [onActivate, onMove]);
  const handleActivate = useCallback(() => latest.current.onActivate(cardId), [cardId]);
  const handleMove = useCallback((action: string) => latest.current.onMove?.(cardId, action), [cardId]);

  const pad = GIVEABLE_HALO_PAD / stand;
  const haloBox = { top: -pad, left: -pad, right: -pad, bottom: -pad, borderRadius: cardRadius(boxW) + pad };

  return (
    <Animated.View
      testID={held?.out ? `hand-held-${cardId}` : `hand-card-${cardId}`}
      nativeID={held?.out ? `card-hand:${cardId}` : undefined}
      style={[
        handStyles.handCardWrap,
        // The card's own box, stated rather than taken from the child: the
        // child is only as wide as this card's tap strip, and a wrapper that
        // narrowed with it would rotate the card about a point left of its
        // centre and bend the fan.
        { left: left + (cardW - boxW) / 2, bottom: bottom + (cardH - boxH) / 2, zIndex: held ? HELD_Z + held.order : zIndex, width: boxW, height: boxH },
        aStyle,
      ]}
    >
      {held && <HeldMarks carry={carry} homeAt={homeAt} armed={held.armed} cardH={cardH} boxW={boxW} boxH={boxH} />}
      {edged && (
        <Animated.View
          testID="hand-chosen-edge"
          pointerEvents="none"
          style={[handStyles.chosenEdge, { inset: -CHOSEN_EDGE * size.laid, bottom: -stock, borderRadius: cardRadius(boxW) + CHOSEN_EDGE * size.laid }, glowStyle]}
        />
      )}
      {giveable === true && (
        <Animated.View
          pointerEvents="none"
          style={[
            handStyles.giveableHalo,
            // No wider than the card is seen: past that the rim would edge the next card, which may not be giveable.
            haloBox,
            { right: Math.max(-GIVEABLE_HALO_PAD, cardW - hitW - cardRadius(cardW)) / stand },
            giveableStyle,
          ]}
        />
      )}
      {received && (
        <Animated.View
          testID="hand-received-highlight"
          pointerEvents="none"
          style={[handStyles.giveableHalo, haloBox, haloStyle]}
        />
      )}
      <CardView
        card={card}
        selected={isSelected}
        onActivate={handleActivate}
        disabled={disabled}
        faceDown={faceDown}
        scale={size.laid}
        tail={stock}
        hitWidth={laidOut(hitW, stand)}
        testID={isStartCard ? "card-start" : undefined}
        hint={hint}
        a11yActions={a11yActions}
        onA11yAction={onMove ? handleMove : undefined}
        tabStop={tabStop}
        decorative={held?.out}
        style={handStyles.cardLayer}
      />
      {turns && <TurningBack card={card} clock={turns} order={zIndex} scale={size.laid} tail={stock} />}
      {marked && (
        <View
          testID="hand-received-edge"
          pointerEvents="none"
          style={[handStyles.receivedEdge, { borderWidth: RECEIVED_EDGE_W / stand, bottom: -stock, borderRadius: cardRadius(boxW) }]}
        />
      )}
      {opens && !isSelected && !held && <CardMark testID="hand-opens" scale={size.laid} tail={stock} />}
      {unlit && <View testID="hand-unlit" pointerEvents="none" style={[handStyles.unlit, { bottom: -stock, borderRadius: cardRadius(boxW) }]} />}
      {giveable === false && (
        <RoomShade style={[{ bottom: -stock, borderRadius: cardRadius(boxW) }, veilStyle]} />
      )}
    </Animated.View>
  );
}

/** The card by id, as CardView compares it: every `game:state` rebuilds every card object. */
export const cardItemPropsEqual = propsEqualExcept<CardItemProps>({
  card: byId,
  place: shallowEqual,
  size: shallowEqual,
  held: shallowEqual,
  entry: "ignore",
});

const CardItem = React.memo(CardItemBase, cardItemPropsEqual);
CardItem.displayName = "CardItem";

/** The shade of the room, over a card that cannot be given. */
function RoomShade({ style }: { style: React.ComponentProps<typeof Animated.View>["style"] }) {
  const room = shadeOf(useCloth());
  return <Animated.View pointerEvents="none" style={[handStyles.ungiveableVeil, { backgroundColor: withAlpha(room, UNGIVEABLE_DIM) }, style]} />;
}

/** The back of a card that turns over in the hand, until it is seen from its other side. */
function TurningBack({ card, clock, order, scale, tail }: { card: Card; clock: SharedValue<number>; order: number; scale: number; tail: number }) {
  const seen = useAnimatedStyle(() => ({ opacity: handTurn(clock.value, order).back ? 1 : 0 }));
  return (
    <Animated.View testID="hand-turning-back" pointerEvents="none" {...a11yHidden()} style={[handStyles.turningBack, seen]}>
      <View style={handStyles.wholeBack}>
        <CardView card={card} faceDown decorative scale={scale} tail={tail} />
      </View>
    </Animated.View>
  );
}

/** What a held card shows of the table under it: a shadow that lengthens as it goes up, and a light round it while letting go would play it. */
function HeldMarks({ carry, homeAt, armed, cardH, boxW, boxH }: { carry: Carry; homeAt: SharedValue<{ dx: number; dy: number }>; armed: SharedValue<boolean> | undefined; cardH: number; boxW: number; boxH: number }) {
  const { by, hold } = carry;
  const reduceMotion = usePrefersReducedMotion();
  const lit = useOwnedValue(0);
  useAnimatedReaction(
    () => armed?.value ?? false,
    (on, was) => {
      if (on !== (was ?? false)) lit.set(withTiming(on ? 1 : 0, { duration: reduceMotion ? 0 : Motion.duration.tap }));
    }
  );
  const shadeStyle = useAnimatedStyle(() => {
    const dark = carriedShadow(by.value, hold.value.y + hold.value.dy - homeAt.value.dy, cardH);
    return { opacity: dark, transform: [{ translateY: dark * SHADOW_FALL * boxH }] };
  });
  const litStyle = useAnimatedStyle(() => ({ opacity: lit.value }));
  const box = { borderRadius: cardRadius(boxW) };
  return (
    <>
      <Animated.View testID="held-shadow" pointerEvents="none" style={[handStyles.heldMark, Shadow.overlay, box, { bottom: SHADOW_FALL * boxH }, shadeStyle]} />
      <Animated.View testID="held-armed" pointerEvents="none" style={[handStyles.heldMark, Shadow.litCard, box, litStyle]} />
    </>
  );
}

// ─── StraightHand ─────────────────────────────────────────────────────────────

/**
 * Getters, read by the throw: a card thrown mid-lift leaves from where it is drawn, not from where
 * its lift is going. Built outside the component because the React Compiler skips a component
 * holding a getter.
 */
function liveFrom(drawn: () => CardPose & { x: number; y: number }, scale: number): CardFrom {
  return {
    get x() {
      return drawn().x;
    },
    get y() {
      return drawn().y;
    },
    get rot() {
      return drawn().rot;
    },
    get scale() {
      return drawn().scale * scale;
    },
  };
}

/** Sends every card still drawn smaller than it is laid out on its way to its own size, once it has stood still for `standMs`. */
function comeNearer(refans: readonly Carry["refan"][], duration: number, easing: typeof RISE_EASING, standMs = 0) {
  "worklet";
  for (const { from, k } of refans) {
    if (from.get().s >= 1 || k.get() === 0) continue;
    const comes = withTiming(0, { duration, easing, reduceMotion: ReduceMotion.Never });
    // Stopped first: a delay lets the move it follows run on.
    if (standMs > 0) k.set(k.get());
    k.set(standMs > 0 ? withDelay(standMs, comes, ReduceMotion.Never) : comes);
  }
}

const AT_HOME = { from: { dx: 0, dy: 0, s: 1 }, k: 0 };

/** The longest the row waits for a gap between frames. */
const LAID_BY_MS = 100;

/** What a move changes of the row, and all of its cards with it. */
type LaidHand = Pick<React.ComponentProps<typeof StraightHand>, "cards" | "store" | "onActivate" | "isMyTurn" | "large" | "lit" | "onReorder" | "play">;

/**
 * The row as it is laid out. After a move the hand closes up and turns to the size it waits at, which draws
 * every card anew: the table changes first, with the played cards gone, and the row follows in slices between
 * frames, or whole once it is due: every other update of the table starts the slices again. `gone` is the
 * cards already off a row still laid out with them. A row that must answer at once does.
 */
function useLaidHand(asked: LaidHand, atOnce: boolean): LaidHand & { gone: readonly string[] } {
  const [laid, setLaid] = useState(asked);
  const standing = laid.cards.filter((was) => asked.cards.some((c) => c.id === was.id));
  // Cards the player has put in another order are laid at once: the old one would draw the card back towards the slot it was taken from.
  const left = asked.cards.length > 0 && standing.length === asked.cards.length && asked.cards.every((c, i) => c.id === standing[i].id);
  const follows = laid !== asked && left && !atOnce;
  if (laid !== asked && !follows) setLaid(asked);
  const latest = useRef(asked);
  useEffect(() => {
    latest.current = asked;
    if (follows) startTransition(() => setLaid(asked));
  }, [follows, asked]);
  useEffect(() => {
    if (!follows) return;
    const due = setTimeout(() => setLaid(latest.current), LAID_BY_MS);
    return () => clearTimeout(due);
  }, [follows]);
  const gone = useMemo(() => (follows ? laid.cards.filter((was) => !asked.cards.some((c) => c.id === was.id)).map((c) => c.id) : []), [follows, laid, asked]);
  return { ...(follows ? laid : asked), gone };
}

export const StraightHand = React.memo(function StraightHand({
  cards: askedCards,
  store: askedStore,
  selection,
  onActivate: askedActivate,
  onClear,
  disabled,
  availW,
  roomW,
  isMyTurn: askedTurn,
  large: askedLarge,
  rise,
  lit: askedLit = true,
  faceDown = false,
  scale = 1,
  giveableIds,
  giveHint,
  refuseHint,
  onReorder: askedReorder,
  play: askedPlay,
  onCardHeld,
  arrivingIndex,
  descendingId,
  receivedId,
  onRefused,
  markedId = null,
  lifted,
  rejectX,
  startCardId,
  ceiling,
  raise = 0,
  deal,
  onOrigins,
}: {
  cards: Card[];
  /** The selection, which each card subscribes to for its own accessible state; the row never re-renders for it. */
  store: SettledSelection;
  /** The same selection on the UI thread, which a tap on the row writes and every card's lift follows. */
  selection: HandSelection;
  /** A screen reader's activate, or Enter or Space: the tap, from the JS thread. */
  onActivate: (id: string) => void;
  /** Escape: puts every chosen card back. */
  onClear?: () => void;
  disabled: boolean;
  /** The hard width: past it the row scrolls rather than clip or bury a card. */
  availW: number;
  /** The share of the table the hand aims at — see HAND_WIDTH_SHARE. */
  roomW: number;
  isMyTurn?: boolean;
  /** As large as on the turn, where that is not when the turn is played. */
  large?: boolean;
  /** What it waits for once it is to be that large; absent where it is so at once. */
  rise?: HandRise;
  lit?: boolean;
  /** Draw backs instead of faces — the hand belongs to someone else. */
  faceDown?: boolean;
  /** The table's own scale — this hand draws its cards at `scale * HAND_SCALE`. */
  scale?: number;
  /**
   * The cards this hand may give, during an exchange. Undefined outside one —
   * an empty array means the exchange is on and nothing qualifies, which is a
   * different hand from an ordinary one.
   */
  giveableIds?: string[];
  /** What tapping a giveable card does. Required whenever `giveableIds` is set. */
  giveHint?: string;
  /** …and why an ungiveable one refuses. */
  refuseHint?: string;
  /**
   * Puts `moved`, one card or several, in slot `to` of the hand without it — the same index
   * space the drag's own gap opens at. Omitted for any hand but the viewer's:
   * an opponent's fan and a spectated one are not arrangeable.
   */
  onReorder?: (moved: string | readonly string[], to: number) => void;
  /** Absent where a drag plays nothing. */
  play?: HandPlay;
  /** `HandRow`'s. */
  onCardHeld?: () => void;
  /**
   * The slot a card still in flight is coming to. The row steps for the hand
   * *including* it and holds that slot empty, so the card lands in a space
   * already waiting rather than over a fan that has not moved.
   */
  arrivingIndex?: number;
  /**
   * The card that slot was held for, named on the render it mounts, so it
   * travels into the space rather than appearing in it. From the row's centre
   * rather than in from the deck: it is arriving off the felt, not being dealt.
   */
  descendingId?: string;
  /** The card just received in an exchange, which glows. */
  receivedId?: string;
  /** The card edged in gold: what the exchange handed over, until the first own play. */
  markedId?: string | null;
  /** A tap landed on a card the exchange rules out. */
  onRefused?: () => void;
  /** Cards an exchange flier draws instead, from its first frame (`ExchangeLegs`). */
  lifted?: SharedValue<string[]>;
  /** The refused key's shake, which the chosen cards share. */
  rejectX?: SharedValue<number>;
  /**
   * The card the opening play must include, when this seat has to open. Only
   * that one card is named, and only while it is still owed: a device flow
   * reaches it by id rather than by counting, because Maestro's `index` sorts
   * matches by position and the arc puts the outermost card a pixel below its
   * neighbours — enough to sort it behind every one of them (#757).
   */
  startCardId?: string;
  /** `TableLayout.handCeiling`, which a chosen card's lift stays under. */
  ceiling: number;
  /** `TableLayout.handRaise`. */
  raise?: number;
  /** Absent while the table deals nothing, and the hand appears in place. */
  deal?: HandDeal;
  /** Each drawn card's resting pose, from the hand zone's centre, in field-card units — where a throw leaves from. */
  onOrigins?: (origins: ReadonlyMap<string, CardFrom>) => void;
}) {
  const { t } = useTranslation();
  const reduceMotion = usePrefersReducedMotion();
  // Declared here rather than in the reordering section below: the row parts
  // for an arriving card only when nothing is held, and the layout is solved
  // above that section.
  const [held, setHeld] = useState<Held | null>(null);
  const asked = useMemo(
    () => ({ cards: askedCards, store: askedStore, onActivate: askedActivate, isMyTurn: askedTurn, large: askedLarge, lit: askedLit, onReorder: askedReorder, play: askedPlay }),
    [askedCards, askedStore, askedActivate, askedTurn, askedLarge, askedLit, askedReorder, askedPlay]
  );
  const { cards, store, onActivate, isMyTurn, large: asLarge, lit, onReorder, play, gone } = useLaidHand(
    asked,
    held !== null || disabled || faceDown || deal !== undefined || giveableIds !== undefined || arrivingIndex !== undefined || descendingId !== undefined
  );
  const n = cards.length;
  const onTurn = isMyTurn === true;
  const [nudge, setNudge] = useState<{ id: string; n: number } | null>(null);
  const refuse = useCallback(
    (id: string) => {
      setNudge((prev) => ({ id, n: (prev?.n ?? 0) + 1 }));
      onRefused?.();
    },
    [onRefused]
  );
  const large = asLarge ?? isMyTurn === true;
  const full = useMemo(() => handCardSize(scale, large, faceDown), [scale, large, faceDown]);
  const pile = deal?.pile ?? NO_OFFSET;
  const drawnRef = useRef(new Map<string, DrawnCard>());
  const onDrawn = useCallback((id: string, d: DrawnCard) => void drawnRef.current.set(id, d), []);
  const giveableSet = useMemo(
    () => (giveableIds === undefined ? null : new Set(giveableIds)),
    [giveableIds]
  );

  // Armed while the hand is empty, so the render on which a hand appears —
  // the start of a match, or of the next one after a rematch — is the render
  // whose cards mount staggered. A single card arriving later (the exchange
  // give-back) mounts with the deal disarmed and simply appears in place.
  const [dealArmed, setDealArmed] = useState(true);
  const [shownCount, setShownCount] = useState(n);
  if (n !== shownCount) {
    setShownCount(n);
    setDealArmed(shownCount === 0);
  }

  // Backs that become this player's own cards turn over where they lie.
  const [backs, setBacks] = useState(faceDown);
  /** How many cards turn over now. */
  const [turning, setTurning] = useState(0);
  if (backs !== faceDown) {
    setBacks(faceDown);
    setTurning(faceDown || reduceMotion ? 0 : n);
  }
  const turnClock = useOwnedValue(0);
  useLayoutEffect(() => {
    if (turning === 0) return;
    const turnFor = handTurnMs(turning);
    const turned = () => {
      setTurning(0);
      uiFeedback("light");
    };
    turnClock.set(0);
    turnClock.set(
      withTiming(turnFor, { duration: turnFor, easing: Easing.linear, reduceMotion: ReduceMotion.Never }, (finished) => {
        "worklet";
        if (finished) scheduleOnRN(turned);
      })
    );
  }, [turning, turnClock]);

  // A drag already under way owns the row, which then holds no slot open for an
  // arrival: the caller stops offering `onReorder` when a card is in the air, but
  // a gesture already in progress keeps its held card for at least one render past that.
  // Solved above the empty-hand return so the scroll effect below it can be a hook.
  const ids = useMemo(() => cards.map((c) => c.id), [cards]);
  const gapAt = held?.gapAt ?? null;
  const heldIds = held?.ids;
  useEffect(() => {
    if (heldIds !== undefined) onCardHeld?.();
  }, [heldIds, onCardHeld]);
  const outIds = gapAt === null ? undefined : heldIds;
  const row = useMemo(
    () => layoutHandRow({ ids, arriving: arrivingIndex, held: outIds, size: full, roomW, availW, ceiling, raise }),
    [ids, arrivingIndex, outIds, full, roomW, availW, ceiling, raise]
  );
  const { size, totalW, scrollable, crop, visibleH, arcRise, tiltOverhang } = row;
  const { w: cardW, h: cardH } = size;
  // A held card goes up over the cloth, past everything a row at rest can reach.
  const topClearance = held === null || !Number.isFinite(ceiling) ? row.topClearance : Math.max(row.topClearance, ceiling + cardH);

  // A row wider than its window is moved by this offset rather than by a
  // ScrollView. The gesture below already has to arbitrate between scrolling
  // the hand and picking a card out of it — a scroller would be a third party
  // to that, one that owns the touch on web the moment it is attached
  // (`tests/e2e/handScroll.spec.ts`) and answers only to a ref the React
  // Compiler will not let this file read. A shared value answers on the UI
  // thread, identically on both platforms, and needs no ref at all.
  //
  // Measured from the row's place at rest, `row.left`, so zero is where the row
  // opens and no effect has to put it there. Playing a card narrows the
  // overhang, and the clamp below carries the row in with it.
  const pan = useSharedValue(0);
  const panLimit = row.panLimit;
  const rowShiftStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: -panShown(pan.value, panLimit) }],
  }));
  const [cursor, setCursor] = useState<{ id: string; index: number }>({ id: "", index: 0 });
  const followFocus = (e: { target: unknown; currentTarget: unknown }) => {
    const target = e.target as HTMLElement;
    // A press focuses the card too: panning then would slide the row out from under the finger, and
    // moving the tab stop would render the row for a tap.
    if (!target.matches(":focus-visible")) return;
    const card = target.closest<HTMLElement>(HAND_CARD);
    if (!card) return;
    const index = cards.findIndex((c) => card.dataset.testid === `hand-card-${c.id}`);
    if (index !== -1) setCursor({ id: cards[index].id, index });
    if (!scrollable) return;
    const box = card.getBoundingClientRect();
    const view = (e.currentTarget as Element).getBoundingClientRect();
    // About the centre, at the unturned width: a tilted card's bounding box is wider than the row lets it show.
    const mid = (box.left + box.right) / 2;
    const half = cardW / 2;
    const by = Math.max(0, mid + half - view.right) - Math.max(0, view.left - (mid - half));
    if (by !== 0) pan.set(panShown(panShown(pan.get(), panLimit) + by, panLimit));
  };

  // ─── Reordering ────────────────────────────────────────────────────────────
  const canReorder = onReorder !== undefined && !disabled && !faceDown;
  // An exchange picks one card, which a slide across several would only keep moving.
  const canSlide = !disabled && !faceDown && giveableIds === undefined;
  // WCAG 2.5.7: reordering is a convenience rather than something the game
  // needs, so the drag has to have a single-pointer equivalent. It is two
  // discrete actions on the card itself, which costs no pixels and shows to
  // nobody who is not asking for it — the same answer `Slider` and
  // `ReplayControls` already give.
  const moveActions = useMemo(
    () => [
      { name: MOVE_LEFT, label: t("gameTable.moveCardLeft") },
      { name: MOVE_RIGHT, label: t("gameTable.moveCardRight") },
    ],
    [t]
  );
  const carries = useCarries(ids);
  const refans = useMemo(() => ids.flatMap((id) => carries[id]?.refan ?? []), [ids, carries]);
  const holds = useOwnedValue(false);
  const follows = askedLarge === true && !large;
  /** Whether a touch came while the row had yet to follow the turn; null once it has. */
  const early = useRef<boolean | null>(null);
  const hasten = useCallback((standMs: number) => {
    holds.set(false);
    scheduleOnUI(comeNearer, refans, motionMs("handResize", reduceMotion), RESIZE_EASING, standMs);
  }, [refans, holds, reduceMotion]);
  // After the cards' own effects, which take the new size and hold it back.
  useLayoutEffect(() => {
    holds.set(cardW > 0 && rise !== undefined);
  }, [cardW, rise, holds]);
  useLayoutEffect(() => {
    if (large && early.current) hasten(Hold.secondTap);
  }, [large, hasten]);
  useLayoutEffect(() => {
    early.current = follows ? false : null;
  }, [follows]);
  const riseMs = motionMs("handRise", reduceMotion);
  useAnimatedReaction(
    () => rise !== undefined && holds.get() && (rise.free.get() || rise.lamps.bottom.get() > 0),
    (comes) => {
      if (!comes) return;
      holds.set(false);
      comeNearer(refans, riseMs, RISE_EASING);
    },
    webDeps([rise, holds, refans, riseMs])
  );
  const lightOut = useRef<(() => void) | null>(null);
  // The light is the hand's coming nearer: a touch ends the two together, and the wait for them. The hand stands
  // still first: grown at once, it would carry another card under a second tap on the same spot.
  const cutShort = useCallback((standMs: number) => {
    lightOut.current?.();
    if (early.current !== null) early.current = true;
    hasten(standMs);
  }, [hasten]);
  const touched = useCallback(() => {
    cutShort(Hold.secondTap);
    return false;
  }, [cutShort]);
  const moveByAction = useCallback(
    (id: string, action: string) => {
      const from = cards.findIndex((card) => card.id === id);
      if (from === -1) return;
      // The slot index is measured in the hand *without* this card, so the
      // card's own index is where it already is and one either side is a step.
      const to = action === MOVE_LEFT ? from - 1 : from + 1;
      if (to < 0 || to > cards.length - 1) return;
      cutShort(0);
      onReorder?.(id, to);
    },
    [cards, onReorder, cutShort]
  );

  const arrangeAt = useCallback(
    (index: number, by: 1 | -1) => {
      const card = cards[index];
      if (card && canReorder && giveableSet?.has(card.id) !== false) moveByAction(card.id, by < 0 ? MOVE_LEFT : MOVE_RIGHT);
    },
    [cards, canReorder, giveableSet, moveByAction]
  );
  useTableKeys({ enabled: !disabled && !faceDown, onTurn: onTurn || giveableIds !== undefined, store, onClear, onArrange: arrangeAt });

  // The cards still in the fan. Held ones are laid out by the finger instead,
  // and the rest are arced as a hand without them inside the row's own unchanged box
  // — which is the whole of "the fan closes behind the card that left".
  const rest = useMemo(() => (outIds === undefined ? cards : cards.filter((c) => !outIds.includes(c.id))), [cards, outIds]);

  // Split either side of the slot, so the hand's centre holds still while the
  // gap opens and nothing shifts out from under the thumb.
  const gapShift = (i: number) => (gapAt === null ? 0 : i >= gapAt ? row.gapW / 2 : -row.gapW / 2);
  const places = row.cards.map((p, i) => (gapShift(i) === 0 ? p : { ...p, shift: p.shift + gapShift(i) }));
  const placeOf = new Map(rest.map((c, i) => [c.id, places[i]]));
  const [ripple, setRipple] = useState<{ of: readonly Card[]; gaps: readonly number[]; nth: number }>({ of: rest, gaps: [], nth: 0 });
  if (ripple.of !== rest) {
    const gaps = gapsBetween(ripple.of.map((c) => c.id), rest.map((c) => c.id));
    setRipple(gaps.length === 0 ? { ...ripple, of: rest } : { of: rest, gaps, nth: ripple.nth + 1 });
  }
  // A card that has gone leaves the stop with whichever now stands in its place.
  const cursorAt = rest.findIndex((c) => c.id === cursor.id);
  const standing = (c: Card) => !gone.includes(c.id);
  const next = rest.findIndex((c, i) => i > cursorAt && standing(c));
  // Focus is looked for before the row has followed. Only a card that had it is worth drawing its neighbour twice for.
  const stopAt = cursorAt === -1 ? Math.min(cursor.index, rest.length - 1) : standing(rest[cursorAt]) ? cursorAt : next === -1 ? rest.findLastIndex(standing) : next;
  const liftH = row.lift;
  const tilt = selectTilt(reduceMotion);
  const refused = useMemo(() => rest.map((c) => giveableSet?.has(c.id) === false), [rest, giveableSet]);
  const fieldW = CARD_W(scale * FIELD_SCALE);
  const cardTable = useCardTable();
  const rowBase = row.base;
  const rowLeft = row.left;
  const handRow = useMemo(() => {
    if (!cardTable) return undefined;
    const { felt, hand, handWindow, motion } = cardTable;
    return { table: cardTable, place: { felt, x: hand.x + rowLeft, y: hand.y + rowBase, clip: scrollable ? handWindow : null, pan, panLimit, motion } };
  }, [cardTable, rowLeft, rowBase, scrollable, pan, panLimit]);
  useEffect(() => {
    if (!onOrigins) return;
    const panNow = () => panShown(pan.get(), panLimit);
    const origins = new Map<string, CardFrom>();
    cards.forEach((card, i) => {
      const place = placeOf.get(card.id) ?? slotPlace(row, i);
      const selected = () => store.get().ids.includes(card.id);
      const d = drawnRef.current.get(card.id);
      const drawn = restingOrigin(
        place,
        d
          ? { shift: () => d.shift.get(), lift: () => d.liftY.get(), tilt: () => d.tilt.get() }
          : { shift: () => place.shift, lift: () => (selected() ? -liftH : 0), tilt: () => (selected() ? tilt : 0) }
      );
      const now = () => {
        const { from, k } = d ? { from: d.carry.refan.from.get(), k: d.carry.refan.k.get() } : AT_HOME;
        const at = { tx: drawn.x - place.restX + from.dx * k, ty: drawn.y - place.restY + from.dy * k, rot: drawn.rot, scale: 1 + (from.s - 1) * k };
        const pose = d
          ? carriedPose(at, d.homeAt.get(), { by: d.carry.by.get(), hold: d.carry.hold.get(), lean: d.carry.lean.get(), land: d.carry.land.get() })
          : at;
        return { ...pose, x: place.restX + pose.tx - panNow(), y: place.restY + pose.ty };
      };
      origins.set(card.id, liveFrom(now, cardW / fieldW));
    });
    onOrigins(origins);
  });

  const hand = ids.join(" ");
  const grab = GRAB_WIDE ? { x: cardW, y: availW } : NO_GRAB;
  const { gestures, pressed, pressAt } = useHandDrag({
    row,
    grab,
    ids,
    hand,
    held,
    setHeld,
    carries,
    selection,
    pan,
    canReorder,
    canSlide,
    canTap: !disabled && !faceDown,
    onTurn,
    play: disabled || faceDown ? undefined : play,
    line: playLine({ visibleH, cardH, ceiling }),
    refused,
    lifted,
    onReorder,
    onRefused: refuse,
  });

  const fan = useMemo(() => litFan(row, raise), [row, raise]);

  if (n === 0) {
    return (
      <View style={[handStyles.handCenter, { width: availW, height: visibleH }]}>
        <EmptyHandLine scale={scale} />
      </View>
    );
  }

  const cardRow = (
    <View
      testID="hand-row"
      pointerEvents={GRAB_WIDE ? "box-none" : "auto"}
      {...(faceDown ? null : { ...a11yToolbar(t("tutorial.yourHand")), ...a11yShortcuts(KEY_SHORTCUTS.hand) })}
      style={[
        handStyles.handRow,
        { width: row.width, height: visibleH },
        GRAB_WIDE && { position: "absolute", left: grab.x, bottom: 0 },
      ]}
    >
      {cards.map((card, slot) => {
        if (gone.includes(card.id)) return null;
        const order = heldIds?.indexOf(card.id) ?? -1;
        const i = rest.indexOf(card);
        const descending = card.id === descendingId;
        const giveable = giveableSet?.has(card.id);
        const place = placeOf.get(card.id) ?? slotPlace(row, slot);
        // A card the exchange has ruled out is a control reporting itself
        // unavailable; offering it two working actions anyway says the opposite
        // in the same breath.
        const arrangeable = canReorder && giveable !== false;
        return (
        <CardItem
          key={card.id}
          card={card}
          store={store}
          place={place}
          size={size}
          // A descending card starts at the row's own centre, where the flight
          // carrying it stops (`seatPoint("bottom")` is `dx: 0`), so crossing
          // and descent are one continuous move; a dealt one starts at the pile.
          entry={
            descending
              ? { kind: "descend", from: entryOffset(row, place, NO_OFFSET) }
              : dealArmed && deal
                ? { kind: "deal", clock: deal.clock, leaveMs: deal.offsetMs + dealLeaveMs(i, null, deal.rounds), opensMs: dealOpensMs(deal.rounds, deal.offsetMs), from: entryOffset(row, place, pile), onDealt: deal.onDealt }
                : null
          }
          onActivate={onActivate}
          shown={selection.shown}
          pressed={pressed}
          pressAt={pressAt}
          carry={carries[card.id]}
          held={order === -1 ? null : { order, out: gapAt !== null, armed: play?.armed }}
          a11yActions={arrangeable ? moveActions : undefined}
          onMove={arrangeable ? moveByAction : undefined}
          onDrawn={onDrawn}
          received={card.id === receivedId}
          marked={card.id === markedId}
          nudge={nudge?.id === card.id ? nudge.n : 0}
          hidden={lifted}
          rejectX={rejectX}
          rects={handRow}
          lift={row.lift}
          tail={deal || descending || order !== -1 ? 0 : row.tail}
          unlit={!lit && order === -1}
          turns={turning > 0 ? turnClock : undefined}
          waitMs={rippleMs(i, ripple.gaps)}
          gapNth={ripple.nth}
          holds={rise !== undefined}
          tabStop={disabled ? undefined : i !== -1 && i === stopAt}
          // An ungiveable card during an exchange is a button that reports
          // itself unavailable, rather than one that silently does nothing.
          disabled={disabled || giveable === false}
          giveable={giveable}
          hint={giveable === undefined ? undefined : giveable ? giveHint : refuseHint}
          faceDown={faceDown}
          zIndex={slot}
          isStartCard={card.id === startCardId}
          opens={card.id === startCardId && deal === undefined}
        />
        );
      })}
      <HandLight fan={fan} left={carries[ids[n >> 1]]?.refan.k} rise={rise} asked={askedLarge === true} near={large} allowed={rise !== undefined && askedLit && !faceDown} store={store} lit={lit === true} outRef={lightOut} />
    </View>
  );
  const rowView = (
    <GestureDetector gesture={gestures}>
      {GRAB_WIDE ? (
        <View pointerEvents="box-none" style={{ width: row.width + 2 * grab.x, height: visibleH + grab.y, marginTop: -grab.y, marginHorizontal: -grab.x }}>
          {cardRow}
        </View>
      ) : (
        cardRow
      )}
    </GestureDetector>
  );

  return (
    <View onStartShouldSetResponderCapture={touched} style={[handStyles.handFrame, { height: visibleH + arcRise }]}>
      {/*
        The hand compresses inside its room, so the window clips only when
        even the index floor cannot fit the row in availW — eighteen cards on
        the smallest phone. The row overflows and is moved under a window that
        clips it, rather than clipping the hand or stepping below the strip
        that shows a card's index. Mounted either way: a change of parent would
        remount every card, and a card mid-resize would snap.

        The window clears everything the row *draws*, which is more than the
        row is tall: `topClearance` above it, and below it the crop plus
        what a tilt hangs past the bottom edge. `overflow` takes both axes
        or neither, so a box sized to the row alone cuts a straight line
        across the fan.

        The two negative margins give that extra room back to the layout,
        so the box occupies exactly `visibleH` and the row lands where an
        unclipped one sits. Stated rather than left to cancel
        out: the parent centres it top to bottom, so a box that is taller than
        what it stands in for moves the hand by half the difference.

        The row's rest place is a plain transform on a box as wide as the row:
        a transform is not rounded to the pixel grid, so the views land where
        the card registry says, and moving the box moves its bounds with it,
        so every card stays inside its parent, which is all UIKit hit-tests.
      */}
      <View
        testID="hand-window"
        style={[
          { width: availW },
          scrollable && [
            {
              marginTop: -topClearance,
              marginBottom: -(crop + tiltOverhang),
              height: topClearance + visibleH + crop + tiltOverhang,
              paddingTop: topClearance,
              overflow: "hidden",
            },
            clipOverflow,
          ],
        ]}
        onFocus={Platform.OS === "web" ? followFocus : undefined}
      >
        <View testID="hand-rest" style={{ width: totalW, transform: [{ translateX: availW / 2 + row.left }] }}>
          <Animated.View testID="hand-pan" style={[{ width: totalW }, rowShiftStyle]}>{rowView}</Animated.View>
        </View>
      </View>
    </View>
  );
});

// ─── Styles ───────────────────────────────────────────────────────────────────

const handStyles = StyleSheet.create({
  handCenter: {
    alignItems: "center",
    justifyContent: "center",
    flexDirection: "row",
    gap: Spacing.slim,
  },
  handFrame: { flexDirection: "row", alignItems: "center" },
  // The three layers of a card, in the order they paint. Stated on all of them,
  // because the iOS renderer does not promise the order they are written in
  // (#209) and two of these resolve opposite ways around the card.
  chosenEdge: { position: "absolute", zIndex: Layer.felt, backgroundColor: TableLook.gold },
  cardLayer: { zIndex: Layer.table },
  handRow: {
    position: "relative",
    alignSelf: "center",
  },
  handCardWrap: { position: "absolute" },
  // Its corner comes from the card's own width at the call site, never from a
  // fixed radius: a card rounds at a share of itself, so a veil rounding at a
  // constant leaves a crescent of undimmed face at each of the four corners —
  // four bright specks on a card that is meant to have receded.
  /** A back is drawn narrower and lower than a face, which would look out from under it. */
  wholeBack: { transformOrigin: "top left", transform: [{ scaleX: CARD_W(1) / CARD_BACK_W(1) }, { scaleY: CARD_H(1) / CARD_BACK_H(1) }] },
  turningBack: { ...StyleSheet.absoluteFill, zIndex: VEIL_Z },
  ungiveableVeil: {
    position: "absolute",
    top: 0, left: 0, right: 0, bottom: 0,
    backgroundColor: withAlpha(shadeOf("verde"), UNGIVEABLE_DIM),
    zIndex: VEIL_Z,
  },
  unlit: { ...StyleSheet.absoluteFill, zIndex: VEIL_Z, backgroundColor: TableLook.unlit },
  // Behind the card (`GIVEABLE_HALO_Z` is `Layer.felt`, under `cardLayer`'s
  // `Layer.table`), so nothing it draws ever reaches the card's own face —
  // only the rim a fan's overlap leaves exposed. `GIVEABLE_HALO_PAD` inset
  // negative, restated as a literal rather than the constant: the stacking
  // scan (tests/ui-rules/stackingIsStated.test.ts) reads insets off the source text.
  //
  // Never a border: a fan overlaps by design, and only the top edge of a
  // bordered card survives it — a run of them joins into one hard line with a
  // square cap at either end, a frame the cards are trapped in rather than a
  // mark on each. A fill has no edge to join.
  heldMark: { ...StyleSheet.absoluteFill, zIndex: Layer.felt },
  receivedEdge: {
    ...StyleSheet.absoluteFill,
    borderColor: Colors.accentText,
  },
  giveableHalo: {
    position: "absolute",
    top: -2, left: -2, right: -2, bottom: -2,
    zIndex: GIVEABLE_HALO_Z,
    backgroundColor: Colors.action,
  },
});
