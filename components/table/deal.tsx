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
import { BACK_SCALE, CARD_BACK_H, CARD_BACK_W } from "@/components/cardFaceModel";
import { Layer, Motion } from "@/lib/theme";
import { withdraw } from "@/lib/device/feedback";
import { stampChange, startOf, useDuring, whenIdle } from "@/lib/motion";
import { handCountOf } from "@/shared/protocol";
import type { Seating, TableLayout } from "@/components/tableLayout";
import type { HandDeal } from "@/components/table/hand";
import { DEAL_GATE_OFFSET_MS, dealArrivalsMs, dealEndMs, dealHoldMs } from "@/lib/timeline/dealTimeline";
import { armGateWatchdog, gateForced } from "@/components/table/gateForced";
import { dealLegs, dealSlotOf, dealSlots, legAt, type DealLeg } from "@/components/table/dealSlots";
import { dealBreath, dealFlight, dealPose } from "@/components/table/dealPose";
import { useTraceSource } from "@/lib/e2eTrace";
import { dealBack, designRect } from "@/components/table/cardRects";
import { useCardRect, useCardTable } from "@/components/table/useCardRects";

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
 * starts as soon as `DealFlights` lets it.
 */
export function useDeal({
  layout,
  seating,
  fresh,
  reduceMotion,
}: {
  layout: TableLayout;
  seating: Seating;
  fresh: boolean;
  reduceMotion: boolean;
}): {
  cards: DealLeg[];
  arrivalsFor: (seat: number) => DealArrivals | undefined;
  hand: Omit<HandDeal, "onDealt"> | undefined;
  dealing: boolean;
  /** The latest deal, kept once it lands: a view keyed by it mounts afresh on each deal, whatever it already held. */
  key: number;
  /** The deal's own clock, ms since its zero; -1 until `DealFlights` starts it, which may be some frames after it mounts. */
  clock: SharedValue<number>;
  startMs: number;
  endMs: number;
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
    if (fresh) setLast(newDeal((last?.key ?? 0) + 1, 0));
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
  const cards = deal && arrivals ? deal.legs : [];
  return {
    cards,
    arrivalsFor: (seat) => arrivals?.[seat],
    hand: deal && arrivals ? { offsetMs: deal.offsetMs, clock: deal.clock, pile: pileFromHand(layout) } : undefined,
    dealing: deal !== null,
    key: last?.key ?? 0,
    clock,
    startMs: deal?.offsetMs ?? 0,
    endMs: deal ? dealEndMs(deal.counts, deal.offsetMs) : 0,
    onLanded,
  };
}

/** The felt's one breath at the deal's onset, `offsetMs` on its clock. */
export function useDealBreath(deal: { offsetMs: number; clock: SharedValue<number> } | undefined) {
  const clock = deal?.clock;
  const onset = deal?.offsetMs ?? 0;
  const scale = useCallback(() => {
    "worklet";
    return clock ? dealBreath(clock.value - onset, Motion.deal.breath) : 1;
  }, [clock, onset]);
  useTraceSource("breath", scale);
  // Read here, not through `scale()`: a mapper follows only the shared values in its own closure.
  return useAnimatedStyle(() => ({ transform: [{ scale: clock ? dealBreath(clock.value - onset, Motion.deal.breath) : 1 }] }));
}

function DealtBack({ legs, scale, clock }: { legs: readonly DealLeg[]; scale: number; clock: SharedValue<number> }) {
  const style = useAnimatedStyle(() => dealPose(legAt(legs, clock.value), clock.value));
  const table = useCardTable();
  const w = CARD_BACK_W(scale * BACK_SCALE);
  const h = CARD_BACK_H(scale * BACK_SCALE);
  const pile = table?.pile;
  const felt = table?.felt;
  const motion = table?.motion;
  const ownRects = useCardRect(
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
      <CardView card={{ id: "bk", suit: null, rank: "3", isJoker: false }} faceDown scale={scale * BACK_SCALE} rectKey={`deal:${legs[0].key}`} rects={ownRects} />
    </Animated.View>
  );
}

/** `due` is -1 until the first held frame fixes it, `ms` after `from` (`stampChange` at mount) on the frame clock. */
interface Hold { idle: SharedValue<boolean>; due: SharedValue<number>; ms: number; from: number }

function dealStepper(clock: SharedValue<number>, origin: SharedValue<number>, hold: Hold, startMs: number, endMs: number, started: (at: number) => void, landed: () => void) {
  return (frame: FrameInfo) => {
    "worklet";
    if (clock.value >= endMs) {
      if (origin.value < 0) {
        origin.value = frame.timestamp;
        scheduleOnRN(landed);
      }
      return false;
    }
    if (origin.value < 0) {
      if (!hold.idle.value) {
        if (hold.due.value < 0) hold.due.value = startOf(frame.timestamp, hold.from) + hold.ms;
        if (frame.timestamp < hold.due.value) return true;
      }
      // A hold run out on a late frame starts at its due time, so the frame's lateness cannot push the deal's end.
      origin.value = hold.due.value < 0 ? frame.timestamp : Math.min(frame.timestamp, hold.due.value);
      scheduleOnRN(started, origin.value + startMs);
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
 * few backs as legs are ever in the air at once. Its clock starts in the first idle period after
 * the commit that mounts it and the hand, or `dealHoldMs` after that mount. On that frame it reports
 * `onStarted(at)`, when the first card will leave in `performance.now()` ms, so the cue is sent
 * ahead; `onLanded` when the last lands, and its frame callback goes idle.
 */
export function DealFlights({ cards, scale, clock, startMs, endMs, onStarted, onLanded }: {
  cards: readonly DealLeg[];
  scale: number;
  clock: SharedValue<number>;
  startMs: number;
  endMs: number;
  onStarted: (at: number) => void;
  onLanded: () => void;
}) {
  const origin = useSharedValue(-1);
  const holdMs = dealHoldMs(startMs);
  const idle = useSharedValue(holdMs === 0);
  const due = useSharedValue(-1);
  const [step] = useState(() => dealStepper(clock, origin, { idle, due, ms: holdMs, from: stampChange() }, startMs, endMs, onStarted, onLanded));
  useDuring(step, true);
  useEffect(() => whenIdle(() => idle.set(true)), [idle]);
  useEffect(() => () => withdraw("deal"), []);
  const slots = useMemo(() => dealSlots(cards), [cards]);
  return (
    <View style={[dealStyles.container, { pointerEvents: "none" as const }]}>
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
});
