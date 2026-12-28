import { useCallback, useEffect, useMemo, useState } from "react";
import { View, StyleSheet } from "react-native";
import Animated, {
  makeMutable,
  useAnimatedStyle,
  useSharedValue,
  type FrameInfo,
  type SharedValue,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { CardView } from "@/components/CardView";
import { BACK_SCALE, CARD_BACK_H, CARD_BACK_W, cardRadius } from "@/components/cardFaceModel";
import { cardShadow, Enamel, Layer } from "@/lib/theme";
import { withdraw } from "@/lib/device/feedback";
import { useDuring } from "@/lib/motion";
import type { Card } from "@/lib/game/gameEngine";
import { handCountOf } from "@/shared/protocol";
import type { Seating, TableLayout } from "@/components/tableLayout";
import type { HandDeal } from "@/components/table/hand";
import { DEAL_GATE_OFFSET_MS, dealArrivalsMs, dealEndMs, dealFelt } from "@/lib/timeline/dealTimeline";
import { armGateWatchdog, gateForced } from "@/components/table/gateForced";
import { dealLegs, dealSlotOf, dealSlots, legAt, type DealLeg } from "@/components/table/dealSlots";
import { dealFlight, dealPose, packPose } from "@/components/table/dealPose";
import { dealBack, designRect } from "@/components/table/cardRects";
import { useCardRect, useCardTable } from "@/components/table/useCardRects";
import { evenly } from "@/lib/evenly";

function pileFromHand(layout: TableLayout) {
  const hand = layout.seatPoint("bottom");
  return { dx: -hand.dx, dy: -hand.dy };
}

/** When each of a seat's cards lands, on the deal's own clock. */
export interface DealArrivals { at: readonly number[]; clock: SharedValue<number> }

/** A deal in progress:`counts` is each seat's hand as dealt, by seat index. */
interface Deal {
  key: number;
  offsetMs: number;
  counts: number[];
  legs: DealLeg[];
  clock: SharedValue<number>;
  landed: boolean;
}

/**
 * A fresh deal is a round nobody has opened yet. The first one waits out the
 * table's own entry beat, where the server's deal gate places it
 * (`DEAL_GATE_OFFSET_MS`); a later one, dealt onto a table already standing,
 * starts at once, and one onto a table the last match's room still stands over waits as the first.
 */
export function useDeal({
  layout,
  seating,
  fresh,
  arrives = false,
  reduceMotion,
}: {
  layout: TableLayout;
  seating: Seating;
  fresh: boolean;
  /** The table is still coming, so a deal waits as the first one does. */
  arrives?: boolean;
  reduceMotion: boolean;
}): {
  cards: DealLeg[];
  arrivalsFor: (seat: number) => DealArrivals | undefined;
  hand: Omit<HandDeal, "onDealt"> | undefined;
  dealing: boolean;
  /** The latest deal, kept once it lands: a view keyed by it mounts afresh on each deal, whatever it already held. */
  key: number;
  /** The deal's own clock, ms since its first frame; -1 before it. `DealFlights` steps it. */
  clock: SharedValue<number>;
  startMs: number;
  endMs: number;
  /** When the viewer feels a card come in, from the first one's start. */
  feltMs: readonly number[];
  onLanded: () => void;
} {
  const { players, viewerSeat } = seating;
  const newDeal = (key: number, offsetMs: number): Deal => {
    const timing = { key, offsetMs, counts: players.map(handCountOf) };
    return { ...timing, legs: dealLegs(layout, seating, timing), clock: makeMutable(-1), landed: false };
  };
  const [last, setLast] = useState<Deal | null>(() => (fresh ? newDeal(1, DEAL_GATE_OFFSET_MS) : null));
  const [idleClock] = useState(() => makeMutable(-1));
  const [dealtFresh, setDealtFresh] = useState(fresh);
  if (fresh !== dealtFresh) {
    setDealtFresh(fresh);
    if (fresh) setLast(newDeal((last?.key ?? 0) + 1, arrives ? DEAL_GATE_OFFSET_MS : 0));
  }
  const deal = last && !last.landed ? last : null;
  if (deal && reduceMotion) setLast({ ...deal, landed: true });
  const clock = deal?.clock ?? idleClock;
  const arrivals = useMemo(
    () =>
      deal && !reduceMotion
        ? deal.counts.map((count, seat) => ({
            at: dealArrivalsMs(count, deal.offsetMs, dealSlotOf(seat, viewerSeat, deal.counts.length)),
            clock: deal.clock,
          }))
        : null,
    [deal, reduceMotion, viewerSeat]
  );
  const dealKey = deal?.key;
  // Bound to its deal: a landing still queued from the last deal's frames must not land the next one.
  const onLanded = useCallback(() => setLast((d) => (d && d.key === dealKey ? { ...d, landed: true } : d)), [dealKey]);
  useEffect(() => {
    if (dealKey === undefined || reduceMotion) return;
    return armGateWatchdog(() => {
      gateForced("deal");
      onLanded();
    });
  }, [dealKey, reduceMotion, onLanded]);
  const mine = last?.counts[viewerSeat] ?? 0;
  const feltMs = useMemo(() => dealFelt(mine), [mine]);
  const cards = deal && arrivals ? deal.legs : [];
  return {
    cards,
    arrivalsFor: (seat) => arrivals?.[seat],
    hand: deal && arrivals ? { offsetMs: deal.offsetMs, clock: deal.clock, pile: pileFromHand(layout) } : undefined,
    dealing: deal !== null,
    key: last?.key ?? 0,
    clock,
    startMs: last?.offsetMs ?? 0,
    endMs: last ? dealEndMs(last.counts, last.offsetMs) : 0,
    feltMs,
    onLanded,
  };
}

const BACK: Card = { id: "bk", suit: null, rank: "3", isJoker: false };

function DealtBack({ legs, scale, clock }: { legs: readonly DealLeg[]; scale: number; clock: SharedValue<number> }) {
  const style = useAnimatedStyle(() => dealPose(legAt(legs, clock.value), clock.value));
  const table = useCardTable();
  const w = CARD_BACK_W(scale * BACK_SCALE);
  const h = CARD_BACK_H(scale * BACK_SCALE);
  const pile = table?.pile;
  const felt = table?.felt;
  const motion = table?.motion;
  useCardRect(
    table,
    `deal:${legs[0].key}`,
    true,
    [clock, motion],
    () => {
      "worklet";
      const f = dealFlight(legAt(legs, clock.value), clock.value);
      return pile && felt && motion && f.inAir ? designRect(dealBack(pile, f, w, h), felt, motion.value) : null;
    }
  );
  return (
    <Animated.View testID="dealt-back" nativeID={`card-deal:${legs[0].key}`} style={[dealStyles.back, style]}>
      <CardView card={BACK} faceDown scale={scale * BACK_SCALE} />
    </Animated.View>
  );
}

/** What is still to be dealt, lying where the cards leave from: a body the height of the pack under its top card. */
function DealPack({ scale, clock, startMs, lastLeavesMs }: { scale: number; clock: SharedValue<number>; startMs: number; lastLeavesMs: number }) {
  const w = CARD_BACK_W(scale * BACK_SCALE);
  const h = CARD_BACK_H(scale * BACK_SCALE);
  const lies = useAnimatedStyle(() => {
    const { opacity, scale: near } = packPose(clock.value, startMs, lastLeavesMs);
    return { opacity, transform: [...evenly(near)] };
  });
  const top = useAnimatedStyle(() => ({ transform: [{ translateY: -h * packPose(clock.value, startMs, lastLeavesMs).tall }] }));
  return (
    <Animated.View testID="deal-pack" style={[dealStyles.back, { width: w, height: h }, lies]}>
      <View style={[StyleSheet.absoluteFill, dealStyles.body, cardShadow("lifted"), { borderRadius: cardRadius(w) }]} />
      <Animated.View style={top}>
        <CardView card={BACK} faceDown scale={scale * BACK_SCALE} />
      </Animated.View>
    </Animated.View>
  );
}

function dealStepper(clock: SharedValue<number>, origin: SharedValue<number>, startMs: number, endMs: number, after: SharedValue<number> | undefined, started: (at: number) => void, landed: () => void) {
  return (frame: FrameInfo) => {
    "worklet";
    if (after && after.value === 0) return true;
    if (clock.value >= endMs) {
      if (origin.value < 0) {
        origin.value = frame.timestamp;
        scheduleOnRN(landed);
      }
      return false;
    }
    if (origin.value < 0) {
      origin.value = frame.timestamp;
      scheduleOnRN(started, frame.timestamp + startMs);
    }
    clock.value = frame.timestamp - origin.value;
    if (clock.value >= endMs) {
      scheduleOnRN(landed);
      return false;
    }
    return true;
  };
}

/**
 * The opponents' hands leaving the pile, round-robin, all on the deal's one clock, drawn by as
 * few backs as legs are ever in the air at once. On its first frame it reports `onStarted(at)`,
 * when the first card will leave in `performance.now()` ms, so the cue is sent ahead; `onLanded`
 * when the last lands, and its frame callback goes idle.
 */
export function DealFlights({ cards, scale, clock, startMs, endMs, after, onStarted, onLanded }: {
  cards: readonly DealLeg[];
  scale: number;
  clock: SharedValue<number>;
  startMs: number;
  endMs: number;
  /** It begins once this has left 0. */
  after?: SharedValue<number>;
  onStarted: (at: number) => void;
  onLanded: () => void;
}) {
  const origin = useSharedValue(-1);
  const [step] = useState(() => dealStepper(clock, origin, startMs, endMs, after, onStarted, onLanded));
  useDuring(step, true);
  useEffect(() => () => withdraw("deal"), []);
  const slots = useMemo(() => dealSlots(cards), [cards]);
  return (
    <View style={[dealStyles.container, { pointerEvents: "none" as const }]}>
      <DealPack scale={scale} clock={clock} startMs={startMs} lastLeavesMs={Math.max(...cards.map((leg) => leg.leaveMs))} />
      {slots.map((legs) => (
        <DealtBack key={legs[0].key} legs={legs} scale={scale} clock={clock} />
      ))}
    </View>
  );
}

const dealStyles = StyleSheet.create({
  container: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: "center",
    justifyContent: "center",
    zIndex: Layer.sheet,
  },
  back: { position: "absolute" },
  body: { backgroundColor: Enamel.ivory.foot },
});
