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
import { cardShadow, Enamel, Layer, Motion } from "@/lib/theme";
import { withdraw } from "@/lib/device/feedback";
import { useDuring } from "@/lib/motion";
import type { Card } from "@/lib/game/gameEngine";
import { handCountOf } from "@/shared/protocol";
import type { Seating, TableLayout } from "@/components/tableLayout";
import type { HandDeal } from "@/components/table/hand";
import { DEAL_GATE_OFFSET_MS, dealArrivalsMs, dealEndMs, dealOpensMs } from "@/lib/timeline/dealTimeline";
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
  pace: SharedValue<number>;
  landed: boolean;
}

/** One sound of a deal: a round of cards down on the cloth, `felt` or not, or the hand fanning open. */
export interface DealSound { at: number; fans: boolean; gain: number; felt: boolean }

/** Each round is a little quieter than the one before it. */
const QUIETER = 0.4;
const FELT_EVERY = 4;
function dealHeard(rounds: number, offsetMs: number): DealSound[] {
  if (rounds === 0) return [];
  const cards = dealArrivalsMs(rounds, offsetMs, null, rounds).map((at, i) => ({ at, fans: false, gain: 1 - (QUIETER * i) / rounds, felt: (i + 1) % FELT_EVERY === 0 }));
  return [...cards, { at: dealOpensMs(rounds, offsetMs), fans: true, gain: 1, felt: true }];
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
  /** How fast the clock runs. */
  pace: SharedValue<number>;
  /** What is heard of it, each at its time on the clock. */
  heard: readonly DealSound[];
  /** Runs what is left of the deal at once, silently but for its end: the viewer wants to play. */
  hurry: () => void;
  onLanded: () => void;
} {
  const { players, viewerSeat } = seating;
  const newDeal = (key: number, offsetMs: number): Deal => {
    const timing = { key, offsetMs, counts: players.map(handCountOf) };
    return { ...timing, legs: dealLegs(layout, seating, timing), clock: makeMutable(-1), pace: makeMutable(1), landed: false };
  };
  const [last, setLast] = useState<Deal | null>(() => (fresh ? newDeal(1, DEAL_GATE_OFFSET_MS) : null));
  const [idleClock] = useState(() => makeMutable(-1));
  const [idlePace] = useState(() => makeMutable(1));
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
            at: dealArrivalsMs(count, deal.offsetMs, dealSlotOf(seat, viewerSeat, deal.counts.length), Math.max(...deal.counts)),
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
  const rounds = Math.max(0, ...(last?.counts ?? []));
  const heard = useMemo(() => dealHeard(rounds, last?.offsetMs ?? 0), [rounds, last?.offsetMs]);
  const pace = deal?.pace ?? idlePace;
  const overtaken = deal !== null && !fresh;
  const hurry = useCallback(() => pace.set(overtaken ? OVERTAKEN : HURRIED), [overtaken, pace]);
  useEffect(() => {
    if (overtaken) pace.set(OVERTAKEN);
  }, [overtaken, pace]);
  const cards = deal && arrivals ? deal.legs : [];
  return {
    cards,
    arrivalsFor: (seat) => arrivals?.[seat],
    hand: deal && arrivals ? { offsetMs: deal.offsetMs, rounds, clock: deal.clock, pile: pileFromHand(layout) } : undefined,
    dealing: deal !== null,
    key: last?.key ?? 0,
    clock,
    startMs: last?.offsetMs ?? 0,
    endMs: last ? dealEndMs(last.counts, last.offsetMs) : 0,
    heard,
    pace,
    hurry,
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

/** What is still to be dealt, lying where the cards leave from: a body the height of the pack under its top card, in two halves while it is shuffled. */
function DealPack(props: Omit<Parameters<typeof HalfPack>[0], "side">) {
  return ([-1, 1] as const).map((side) => <HalfPack key={side} side={side} {...props} />);
}

function HalfPack({ side, scale, clock, startMs, lastLeavesMs }: { side: -1 | 1; scale: number; clock: SharedValue<number>; startMs: number; lastLeavesMs: number }) {
  const w = CARD_BACK_W(scale * BACK_SCALE);
  const h = CARD_BACK_H(scale * BACK_SCALE);
  const lies = useAnimatedStyle(() => {
    const { opacity, scale: near, half, turn } = packPose(clock.value, startMs, lastLeavesMs);
    // Whole again, the pack is the one on top.
    return { opacity: side < 0 && half === 0 ? 0 : opacity, transform: [{ translateX: side * half * w }, { rotate: `${side * turn}deg` }, ...evenly(near)] };
  });
  const top = useAnimatedStyle(() => ({ transform: [{ translateY: -h * packPose(clock.value, startMs, lastLeavesMs).tall }] }));
  return (
    <Animated.View testID={side < 0 ? "deal-pack-half" : "deal-pack"} style={[dealStyles.back, { width: w, height: h }, lies]}>
      <View style={[StyleSheet.absoluteFill, dealStyles.body, cardShadow("lifted"), { borderRadius: cardRadius(w) }]} />
      <Animated.View style={top}>
        <CardView card={BACK} faceDown scale={scale * BACK_SCALE} />
      </Animated.View>
    </Animated.View>
  );
}

/** The clock makes up what a late frame lost by running this much faster. */
const CATCH_UP = 1.35;
const HURRIED = 5;
/** The round is played already: what is left of the deal goes down unheard, under the play's own sound. */
const OVERTAKEN = 8;

function dealStepper({ clock, pace, heard, startMs, endMs, after }: Pick<DealRun, "clock" | "pace" | "heard" | "startMs" | "endMs" | "after">, { born, origin, sent }: { born: SharedValue<number>; origin: SharedValue<number>; sent: SharedValue<number> }, started: (at: number) => void, sounds: (i: number, at: number) => void, landed: () => void) {
  return (frame: FrameInfo) => {
    "worklet";
    if (after && after.value === 0) {
      born.value = frame.timestamp;
      return true;
    }
    if (clock.value >= endMs) {
      if (origin.value < 0) {
        origin.value = frame.timestamp;
        scheduleOnRN(landed);
      }
      return false;
    }
    if (origin.value < 0) {
      // `born` is when the deal was handed over, which with no frames drawn can be long ago; what the first frame took is not made up, only counted in the lag.
      if (born.value < 0) born.value = frame.timestamp;
      origin.value = Math.min(frame.timestamp, born.value + Motion.deal.lag);
      if (origin.value + startMs >= frame.timestamp - Motion.deal.lag) scheduleOnRN(started, origin.value + startMs);
    }
    const behind = frame.timestamp - origin.value - clock.value;
    const span = Math.min(frame.timeSincePreviousFrame ?? 0, Motion.deal.step);
    const stepped = pace.value > 1 ? clock.value + span * pace.value : clock.value < 0 ? 0 : clock.value + Math.min(behind, span * CATCH_UP);
    clock.value = Math.max(stepped, frame.timestamp - born.value - Motion.deal.lag);
    while (sent.value < heard.length && heard[sent.value].at <= clock.value + Motion.deal.ahead) {
      const sound = heard[sent.value];
      // What a stall ran past is not heard late, or it would all sound at once.
      if (sound.at >= clock.value && (pace.value === 1 || (sound.fans && pace.value < OVERTAKEN))) scheduleOnRN(sounds, sent.value, frame.timestamp + sound.at - clock.value);
      sent.value += 1;
    }
    if (clock.value >= endMs) {
      scheduleOnRN(landed);
      return false;
    }
    return true;
  };
}

interface DealRun {
  cards: readonly DealLeg[];
  scale: number;
  clock: SharedValue<number>;
  startMs: number;
  endMs: number;
  /** It begins once this has left 0. */
  after?: SharedValue<number>;
  pace: SharedValue<number>;
  heard: readonly DealSound[];
  onStarted: (at: number) => void;
  onHeard: (sound: DealSound, at: number) => void;
  onLanded: () => void;
}

/**
 * The opponents' hands leaving the pile, round-robin, all on the deal's one clock, drawn by as
 * few backs as legs are ever in the air at once. On its first frame it reports `onStarted(at)`,
 * when the shuffle begins in `performance.now()` ms, so the cue is sent ahead; then `onHeard(sound, at)`
 * just before each of `heard`, off the clock the cards move by, so that no stall parts them; `onLanded`
 * when the hand lies open, and its frame callback goes idle.
 */
export function DealFlights({ cards, scale, onStarted, onHeard, onLanded, ...run }: DealRun) {
  const { clock, startMs } = run;
  const origin = useSharedValue(-1);
  const born = useSharedValue(-1);
  const sent = useSharedValue(0);
  useEffect(() => born.set(performance.now()), [born]);
  const [step] = useState(() => dealStepper(run, { born, origin, sent }, onStarted, (i, at) => onHeard(run.heard[i], at), onLanded));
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
