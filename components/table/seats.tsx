import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { propsEqualExcept, sameData } from "@/lib/memo";
import { PixelRatio, View, StyleSheet, type TextProps, type ViewProps } from "react-native";
import { TableText } from "./TableText";
import { AwayMark, PassedMark, SeatAwaySpoken } from "./notices/seatMarks";
import { NOTICE_FACES } from "./noticeModel";
import { besidePartner, marksSeat, roomBeside, seatCountBox, seatMarkRow, seatNameRow, type SeatMarkState } from "./seatWords";
import { keyScale, risenBy, SEAT_AWAY, SEAT_COUNT, SEAT_RING, SEAT_SECONDS, SEAT_STATURE, seatDisc, seatRise, seatNameSet, type OpponentSide, type SeatLine } from "@/components/seatLayout";
import type { Rect } from "@/components/tableLayout";
import { HeldHand } from "./heldHand";
import { passedSeats } from "@/components/passes";
import { handCountOf } from "@/shared/protocol";
import Animated, {
  useAnimatedStyle,
  useDerivedValue,
  useSharedValue,
  withTiming,
  withDelay,
  withSequence,
  ReduceMotion,
  Easing,
  cancelAnimation,
  useAnimatedReaction,
  type SharedValue,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import type { DealArrivals } from "./deal";
import { standsIn } from "./saidActs";
import { wonBy, type TakenBy } from "./trick";
import { actAtLanding } from "./figureActModel";
import { useFigureAct, useGlance } from "./useFigureAct";
import { NO_LANDING, type LandingSignal } from "./useFlightClock";
import { useLandingReaction } from "./useLandingReaction";
import { useClockFade } from "./useClockFade";
import { useSeatComing, useStanding, type SeatComing } from "./arrival";
import { burning, shines } from "./lampLight";
import type { Lamps } from "./lamps";
import { useCountdown, useSecondsLeft, type CountdownClock } from "./countdown";
import { ClockBead } from "./keyClock";
import type { RingFlash } from "./ExchangeLegs";
import Svg, { Path } from "react-native-svg";
import Ionicons from "@expo/vector-icons/Ionicons";
import { Figure } from "@/components/parts/Figure";
import type { Figure as FigureOf } from "@/components/parts/figureModel";
import { tableFontSize } from "@/components/cardFaceModel";
import { a11yGroup, a11yHidden } from "@/lib/a11y";
import { useTranslation } from "@/lib/i18n";
import { Enamel, Font, IconSize, LastCard, Motion, motionMs, TableLook } from "@/lib/theme";
import { placementMetal, positionLabel } from "@/lib/placement";
import { SEATS_MAX } from "@/shared/seats";
import { SEAT_MEDAL, SeatMedal } from "@/components/table/medal";
import { useSeatOut, type SeatOut } from "@/components/table/roundPodium";
import { pulseRepeats, RING_PULSE_MS, urgentThresholdSeconds } from "@/components/turnTimerUi";
import { usePrefersReducedMotion } from "@/lib/accessibility";
import { inPixels, lightInSteps, repeatTimes, useOwnedValue } from "@/lib/motion";
import type { Combination, Player } from "@/lib/game/gameEngine";
import { useRingProbe } from "@/lib/diagnostics";
import { webDeps } from "@/lib/platform";
import { evenly } from "@/lib/evenly";

/** An exchange's marks on a seat: lit while its card is in the air, pinged as it leaves or rests. */
export interface SeatMark { lit: boolean; seat: number; flash: SharedValue<RingFlash> }

/** A seat is lit while it is on move or the exchange marks it: its ring, its glow and its name all read this. */
const seatLit = (isActive: boolean, mark?: Pick<SeatMark, "lit">) => isActive || mark?.lit === true;

/** A slot takes its mark as separate values: one object built per table render would re-render the memoized slot on every commit. */
type SlotMark = { seat?: number; marked?: boolean; flash?: SharedValue<RingFlash> };
const markOf = ({ seat, marked, flash }: SlotMark): SeatMark | undefined =>
  flash && { lit: marked === true, seat: seat ?? -1, flash };

/**
 * Which seats have already answered the round on the table. Derived rather
 * than stored, so a new lead empties it on the same commit that lands the
 * card and no effect has to clear it.
 */
export function usePassedSeats(
  currentTurnIndex: number,
  lastPlayedBy: number,
  lastPlayedCombination: Combination | null,
  players: readonly Player[]
): number[] {
  return useMemo(
    () =>
      passedSeats({
        currentTurnIndex,
        lastPlayedBy,
        lastPlayedCombination,
        outOfCards: players.map((p) => handCountOf(p) === 0),
      }),
    [currentTurnIndex, lastPlayedBy, lastPlayedCombination, players]
  );
}

/**
 * The seat's place if it emptied its hand. The round's end also places the
 * last seat, still holding its cards: that one shows them, not a trophy.
 */
function wentOutAt(player: Player, held: number): number | undefined {
  return held === 0 ? player.finishPosition : undefined;
}

/**
 * How many of a deal's cards have landed at this seat, read off the deal's own
 * clock. Unbounded with no deal running or once the last has landed, so a card
 * the seat is handed later still counts.
 */
function useArrivedCount(arrivals: DealArrivals | undefined): number {
  const [n, setN] = useState(0);
  const [of, setOf] = useState(arrivals);
  if (of !== arrivals) {
    setOf(arrivals);
    setN(0);
  }
  const at = arrivals?.at;
  const clock = arrivals?.clock;
  useAnimatedReaction(
    () => (at && clock ? at.filter((ms) => ms <= clock.value).length : 0),
    (now, prev) => {
      if (now !== prev) scheduleOnRN(setN, now);
    },
    webDeps([at, clock])
  );
  if (!arrivals) return Infinity;
  return n >= arrivals.at.length ? Infinity : n;
}

// ─── SeatRing ─────────────────────────────────────────────────────────────────
//
// A seat is a medal off the table's rim, its player's figure standing out of it, a hand held before its chest. While the
// seat is on move a gold ring stands round the medal, open at the foot where the hand is, and drains with the turn's clock.

const RING_STROKE = 4;
const RING_GROOVE = 5;
/** What the hand would cover of the ring, in degrees. */
const RING_OPEN = 130;
const RING_SPAN = 360 - RING_OPEN;
const RING_HALF = RING_SPAN / 2;
const RING_FROM = -RING_HALF;
/** The ring drains from its right end to its left: a half of the circle ending at the left foot, and before it what is left of the span. */
const RING_LAST = 180;
const RING_FIRST = RING_SPAN - RING_LAST;
/** What a stroke's round end adds to its arc: turned out of the clip with it. */
const RING_CAP = 5;
const RING_PING_SCALE = 1.25;
const RING_PULSE_LOW = 0.6;

/** A hold stops the sweep where it stands, and it runs on from there once released. */
export type SeatCountdown = CountdownClock;
const clockKey = (c: SeatCountdown) => `${c.key}|${c.counting}`;

/**
 * The turn clock, drawn as an arc around the seat on move. It is a display of
 * the same window the viewer's own chip counts down, so it is armed by the
 * turn changing rather than by a deadline of its own — there is no per-seat
 * deadline to read, online or off.
 */
export function CountdownRing({
  size,
  clock,
  leaving,
  scale,
  fade,
  waits = false,
}: {
  /** The time somebody has to come back in: ivory to its end, with no alarm. */
  waits?: boolean;
  size: number;
  clock: CountdownClock;
  /** The seat has handed the turn on and the ring is fading where it stands. */
  leaving: boolean;
  scale: number;
  fade: SharedValue<number>;
}) {
  const stroke = RING_STROKE * scale;
  const box = size + 2 * SEAT_RING * scale;
  const swept = useSharedValue(0);
  const urgent = useSharedValue(0);
  const pulse = useSharedValue(1);
  const reduceMotion = usePrefersReducedMotion();
  const { seconds, key, elapsedMs } = clock;
  const held = leaving || !clock.counting;
  const armed = useRef("");

  useEffect(() => {
    const ranMs = elapsedMs();
    if (armed.current !== key) {
      armed.current = key;
      swept.value = 0;
      urgent.value = 0;
      pulse.value = 1;
    }
    if (held) return;
    // As it is cut, it shows how much is left; without motion it stands there.
    if (waits) {
      swept.value = Math.min(ranMs / (seconds * 1000), 1);
      if (!reduceMotion) swept.value = withTiming(1, { duration: Math.max(seconds * 1000 - ranMs, 0), easing: Easing.linear });
      return () => cancelAnimation(swept);
    }
    const leftMs = Math.max(seconds * 1000 - ranMs, 0);
    const urgentFor = urgentThresholdSeconds(seconds);
    const calmMs = Math.max(Math.max(seconds - urgentFor, 0) * 1000 - ranMs, 0);
    if (!reduceMotion) swept.value = withTiming(1, { duration: leftMs, easing: Easing.linear });
    // A timer and no `withDelay`, which writes its value, and so works out every style that reads it, each frame it waits.
    const alarm = setTimeout(() => {
      urgent.value = withTiming(1, { duration: motionMs("shift", reduceMotion), reduceMotion: ReduceMotion.Never });
      if (reduceMotion) return;
      const dim = { duration: RING_PULSE_MS / 2, easing: Easing.inOut(Easing.sin) };
      const beats = repeatTimes(withSequence(withTiming(RING_PULSE_LOW, dim), withTiming(1, dim)), pulseRepeats(urgentFor * 1000, leftMs));
      if (beats !== null) pulse.value = beats;
    }, calmMs);
    return () => {
      clearTimeout(alarm);
      cancelAnimation(swept);
      cancelAnimation(urgent);
      cancelAnimation(pulse);
      pulse.value = 1;
    };
  }, [key, seconds, held, waits, reduceMotion, swept, urgent, pulse, elapsedMs]);

  // Each part of the ring turns out of its own clip: a transform the compositor runs, where an animated
  // stroke prop re-rasterises the SVG every frame. Drawn clockwise and mirrored, so the time gives way to the left.
  // It turns by half a pixel of the screen, so that most frames draw nothing.
  const step = 180 / (Math.PI * box * PixelRatio.get());
  const firstTurn = useAnimatedStyle(() => ({ transform: [{ rotate: `${Math.min(Math.round((swept.value * RING_SPAN) / step) * step, RING_FIRST + RING_CAP)}deg` }] }));
  const lastTurn = useAnimatedStyle(() => ({ transform: [{ rotate: `${Math.max(Math.round((swept.value * RING_SPAN) / step) * step - RING_FIRST, 0)}deg` }] }));
  // One style per view: an animated style drives only one of the views it is given.
  const lastRed = useAnimatedStyle(() => ({ opacity: urgent.value }));
  const firstRed = useAnimatedStyle(() => ({ opacity: urgent.value }));
  const lastGold = useAnimatedStyle(() => ({ opacity: 1 - urgent.value }));
  const firstGold = useAnimatedStyle(() => ({ opacity: 1 - urgent.value }));
  const pulseStyle = useAnimatedStyle(() => ({ opacity: pulse.value * fade.value }));
  // Two arcs cross-faded rather than one recoloured, for the same reason the
  // sweep is a transform: opacity composites, an animated stroke re-rasterises.
  const part = (from: number, to: number, gold: typeof lastGold, red: typeof lastRed, testID: string) => (
    <>
      <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, gold]}>
        <OpenRing box={box} scale={scale} stroke={stroke} colour={waits ? TableLook.ivory : TableLook.gold} from={from} to={to} />
      </Animated.View>
      {!waits && (
        <Animated.View testID={testID} pointerEvents="none" style={[StyleSheet.absoluteFill, red]}>
          <OpenRing box={box} scale={scale} stroke={stroke} colour={TableLook.red} from={from} to={to} />
        </Animated.View>
      )}
    </>
  );
  const c = box / 2;
  const whole = { width: box, height: box };

  return (
    <Animated.View testID={waits ? "seat-away-clock" : "seat-turn-clock"} pointerEvents="none" style={[seatStyles.ring, { top: -SEAT_RING * scale, left: -SEAT_RING * scale }, whole, pulseStyle]}>
      <OpenRing box={box} scale={scale} stroke={RING_GROOVE * scale} colour={Enamel.track.lit} />
      <View style={[seatStyles.ring, whole, RING_SET]}>
        <View style={[seatStyles.ringClip, { left: 0, width: c, height: box }]}>
          <Animated.View testID="seat-turn-clock-first" style={[seatStyles.ring, { left: 0 }, whole, firstTurn]}>
            {part(-RING_FIRST, 0, firstGold, firstRed, "seat-turn-clock-urgent-first")}
          </Animated.View>
        </View>
        <View style={[seatStyles.ringClip, { left: c, width: c, height: box }]}>
          <Animated.View testID="seat-turn-clock-last" style={[seatStyles.ring, { left: -c }, whole, lastTurn]}>
            {part(0, RING_LAST, lastGold, lastRed, "seat-turn-clock-urgent-last")}
          </Animated.View>
        </View>
      </View>
    </Animated.View>
  );
}

/** The grace of a seat whose player is away, running down round its medal in the ring its turn is counted in. */
function AwayRing({ seconds, resetKey, size, scale }: { seconds: number; resetKey: string; size: number; scale: number }) {
  const clock = useCountdown({ seconds, resetKey, running: true });
  const fade = useSharedValue(1);
  return <CountdownRing waits size={size} clock={clock} leaving={false} scale={scale} fade={fade} />;
}

/** From where the two clips meet to where the ring's two ends stand level at the foot, mirrored. */
const RING_SET = { transform: [{ scaleX: -1 }, { rotate: `${RING_HALF - RING_LAST}deg` }] };

/** An arc of the ring round a medal, clockwise from twelve o'clock; all of what the hand leaves of it, unless told. */
function OpenRing({ box, scale, stroke, colour, from = RING_FROM, to = RING_HALF }: { box: number; scale: number; stroke: number; colour: string; from?: number; to?: number }) {
  const c = box / 2;
  // Inset by the groove as drawn: any less and a scaled-up stroke is cut flat by the box.
  const r = c - (RING_GROOVE * scale) / 2;
  const at = (deg: number) => `${c + r * Math.sin((deg * Math.PI) / 180)} ${c - r * Math.cos((deg * Math.PI) / 180)}`;
  return (
    <Svg width={box} height={box}>
      <Path d={`M ${at(from)} A ${r} ${r} 0 ${to - from > RING_LAST ? 1 : 0} 1 ${at(to)}`} stroke={colour} strokeWidth={stroke} strokeLinecap="round" fill="none" />
    </Svg>
  );
}

function SeatRing({
  name,
  seat,
  isActive,
  waits,
  passed,
  taken,
  landing,
  finishPos,
  scale,
  rise,
  countdown,
  mark,
  side,
  look,
  ending,
  seats,
  away,
  partner,
  holdsOne,
  lamps,
}: {
  holdsOne: boolean;
  lamps?: Lamps;
  /** Plays on the viewer's side: an ivory rim, where the others' is black. */
  partner: boolean;
  /** The grace its player is away on. */
  away?: { seconds: number; resetKey: string };
  look: FigureOf;
  ending?: SharedValue<number>;
  seats: number;
  name: string;
  seat: number;
  isActive: boolean;
  waits: boolean;
  passed: boolean;
  taken: SharedValue<TakenBy | null>;
  landing: SharedValue<LandingSignal>;
  side: OpponentSide;
  finishPos?: number;
  scale: number;
  rise: number;
  /** The turn window, on the seat that is on move. Absent on every other seat. */
  countdown?: SeatCountdown;
  mark?: SeatMark;
}) {
  // One shot when the seat takes the turn: the ring itself says who is on move
  // for as long as it lasts, so this only has to catch the eye at the handover.
  const pingScale = useSharedValue(1);
  const pingOpacity = useSharedValue(0);
  const reduceMotion = usePrefersReducedMotion();
  const ping = useCallback(() => {
    "worklet";
    pingScale.set(1);
    pingOpacity.set(0.9);
    pingScale.set(withTiming(RING_PING_SCALE, { duration: Motion.duration.reveal, easing: Easing.out(Easing.cubic) }));
    pingOpacity.set(withTiming(0, { duration: Motion.duration.reveal, easing: Easing.out(Easing.quad) }));
  }, [pingScale, pingOpacity]);
  useEffect(() => {
    if (!isActive || reduceMotion) return;
    ping();
  }, [isActive, reduceMotion, ping]);
  const flash = mark?.flash;
  const own = mark?.seat ?? -1;
  // On the frame the exchange stepper writes it, not a render later.
  useAnimatedReaction(
    () => (flash && flash.value.seat === own ? flash.value.seq : -1),
    (seq, prev) => {
      if (seq >= 0 && prev !== null && seq !== prev && !reduceMotion) ping();
    }
  );
  const lit = seatLit(isActive, mark);
  const probe = useRingProbe(name);
  const clock = useClockFade(countdown ?? null, clockKey, side);

  useEffect(
    () => () => {
      cancelAnimation(pingScale);
      cancelAnimation(pingOpacity);
    },
    [pingScale, pingOpacity]
  );

  const disc = seatDisc(scale);
  const pingStyle = useAnimatedStyle(() => ({
    opacity: lightInSteps(pingOpacity.value),
    transform: [...evenly(inPixels(pingScale.value, disc / 2))],
  }));

  const { risen, light, named } = useRise(isActive, mark?.lit === true, scale, rise, side, clock.shown !== null, lamps);

  const { t } = useTranslation();
  const u = keyScale(scale);
  const size = seatDisc(scale);
  const { style: acting, mood, play } = useFigureAct(side, u);
  const looking = useGlance(side, u, landing, lamps);
  useLandingReaction(landing, (l) => {
    "worklet";
    const next = actAtLanding(l, seat, holdsOne);
    if (next) play(next);
  });
  useEffect(() => standsIn(seat, play), [seat, play]);
  useTrickWon(taken, seat, () => {
    "worklet";
    play("hop");
  });
  const before = useRef(passed);
  useEffect(() => {
    const was = before.current;
    before.current = passed;
    if (passed && !was) play("nod");
  }, [passed, play]);
  const ringBox = size + 2 * SEAT_RING * u;
  const ringAt = { top: -SEAT_RING * u, left: -SEAT_RING * u, width: ringBox, height: ringBox, borderRadius: ringBox / 2, borderWidth: RING_STROKE * u };
  const metal = finishPos === undefined ? null : placementMetal(finishPos, seats);
  // A seat drawn already out keeps its medal still; one that holds cards again has its next medal struck.
  const [restored, setRestored] = useState(finishPos !== undefined);
  if (restored && finishPos === undefined) setRestored(false);
  const medalReach = (-SEAT_MEDAL * u) / 2;
  return (
    <View ref={probe} testID="seat-ring" {...({ dataSet: { seatLit: String(lit) } } as ViewProps)} style={{ width: size, height: size }}>
      <Animated.View testID="seat-ring-ping" pointerEvents="none" style={[seatStyles.goldRing, ringAt, pingStyle]} />
      <Animated.View testID="seat-figure" style={[StyleSheet.absoluteFill, risen]}>
      <Animated.View style={[StyleSheet.absoluteFill, acting]}>
        <Figure name={name} look={look} size={size} stature={SEAT_STATURE[side]} unit={u} mood={mood} out={passed} waits={waits || lit} lit={light} litFrom={side === "left" ? "right" : "left"} looking={looking} testID="seat-disc">
          {partner && <View testID="seat-partner-rim" pointerEvents="none" style={[seatStyles.partnerRim, { inset: -PARTNER_RIM * u, borderRadius: size / 2 + PARTNER_RIM * u, borderWidth: PARTNER_RIM * u }]} />}
          {/* Shown and hidden, never built: an SVG made anew on every bot's turn is what the move would wait for. */}
          <Animated.View testID="seat-turn-ring" pointerEvents="none" style={[seatStyles.ring, { top: -SEAT_RING * u, left: -SEAT_RING * u }, named]}>
            <OpenRing box={ringBox} scale={u} stroke={RING_STROKE * u} colour={TableLook.gold} />
          </Animated.View>
          {clock.shown && <CountdownRing size={size} clock={clock.shown} leaving={!countdown} scale={u} fade={clock.opacity} />}
          {away && !clock.shown && <AwayRing key={away.resetKey} {...away} size={size} scale={u} />}
        </Figure>
      </Animated.View>
      </Animated.View>
      {metal && finishPos !== undefined && (
        <View
          testID="seat-medal"
          {...a11yGroup(t("seat.finishedA11yLabel", { position: positionLabel(finishPos, t) }))}
          style={[seatStyles.medal, { bottom: medalReach }, side === "left" ? { left: medalReach } : { right: medalReach }]}
        >
          <SeatMedal place={finishPos} seats={seats} scale={u} arrives={!restored} ending={ending} />
        </View>
      )}
      {countdown && <SeatSeconds clock={countdown} scale={u} side={side} size={size} />}
    </View>
  );
}

/** The figure on move, or marked by an exchange, stands a little higher and nearer than the rest, in the light over it. Over a table the lamp alone says when a turn is on: it stays a moment on a seat's last card, and nobody else may be named meanwhile. No lamp burns for a mark. */
function useRise(active: boolean, marked: boolean, scale: number, rise: number, side: OpponentSide, /** Its clock stands where its ring would. */ timed: boolean, lamps?: Lamps) {
  const reduceMotion = usePrefersReducedMotion();
  const up = marked || (active && !lamps);
  const at = useOwnedValue(up ? 1 : 0);
  useEffect(() => {
    at.set(withTiming(up ? 1 : 0, { duration: motionMs("turnLight", reduceMotion), easing: Easing.out(Easing.cubic), reduceMotion: ReduceMotion.Never }));
  }, [up, reduceMotion, at]);
  const stands = useDerivedValue(() => Math.max(at.value, lamps ? lamps[side].value : 0));
  const { dx, dy, s } = risenBy(scale, side, rise);
  const travel = Math.abs(dy) + ((s - 1) * seatDisc(scale)) / 2;
  const risen = useAnimatedStyle(() => {
    const up = inPixels(stands.value, travel);
    return { transform: [{ translateY: dy * up }, { translateX: dx * up }, ...evenly(1 + (s - 1) * up)] };
  });
  const named = useAnimatedStyle(() => ({ opacity: timed ? 0 : lightInSteps(stands.value) }));
  const light = useDerivedValue(() => (lamps ? Math.max(at.value, shines(burning(lamps[side].value, lamps.dip.value, lamps.own[side].value), lamps.swell.value)) : at.value));
  return { risen, light, named };
}

/** The last seconds of a seat's turn, on the medal's side away from the table: what stands before the figure is its hand. */
function SeatSeconds({ clock, scale, side, size }: { clock: SeatCountdown; scale: number; side: OpponentSide; size: number }) {
  const urgent = urgentThresholdSeconds(clock.seconds);
  const left = useSecondsLeft(clock, clock.counting, urgent + 1);
  if (left <= 0 || left > urgent) return null;
  const out = -SEAT_SECONDS.out * scale;
  return (
    <View pointerEvents="none" {...a11yHidden()} style={[seatStyles.seconds, { top: 2 * SEAT_SECONDS.low * size }, side === "right" ? { right: out } : { left: out }]}>
      <ClockBead seconds={left} scale={scale} testID="seat-seconds" />
    </View>
  );
}

// ─── OpponentSeat ─────────────────────────────────────────────────────────────

/** The count beside a name: the cards held, red on the last one, or the place of a seat that went out without a medal. */
export function SeatCount({ cards, last, place, scale }: { cards: number; last: boolean; place?: number; scale: number }) {
  const { t } = useTranslation();
  const u = keyScale(scale);
  const box = seatCountBox(last);
  const text = { fontSize: tableFontSize(last ? LAST_FS : COUNT_FS, u) };
  const { swell, glow } = useLastSwell(last);
  const corner = { borderRadius: COUNT_RADIUS * u };
  return (
    <Animated.View
      testID="seat-card-count"
      style={[swell, seatStyles.count, last && seatStyles.countLast, last && { borderWidth: LAST_EDGE * u }, { minWidth: box.w * u, height: box.h * u, marginLeft: SEAT_COUNT.gap * u }, corner]}
    >
      {last && <Animated.View testID="seat-last-glow" pointerEvents="none" style={[StyleSheet.absoluteFill, corner, { boxShadow: `0px 0px ${LAST_SWELL.glow * u}px ${LAST_SWELL.spread * u}px ${LastCard.glow}` }, glow]} />}
      {place !== undefined ? (
        <View {...a11yGroup(t("seat.finishedA11yLabel", { position: positionLabel(place, t) }))}>
          <TableText testID="seat-finish-place" {...a11yHidden()} style={[seatStyles.countText, text]}>
            {positionLabel(place, t)}
          </TableText>
        </View>
      ) : (
        <TableText style={[seatStyles.countText, last && seatStyles.countTextLast, text]}>{cards}</TableText>
      )}
    </Animated.View>
  );
}

/** How long a winner's name stays gold, and how it comes and goes. */
const GOLD = { lasts: 1100, comes: 120, goes: 320 };

interface NameLook {
  face: keyof typeof NOTICE_FACES;
  fontSize: number;
  children: string;
}

/** A winner's name in gold over their own, once for each trick that comes to them. */
function GoldName({ taken, seat, face, fontSize, children }: NameLook & { taken: SharedValue<TakenBy | null>; seat: number }) {
  const [won, setWon] = useState(0);
  useTrickWon(taken, seat, (nth) => {
    "worklet";
    scheduleOnRN(setWon, nth);
  });
  return won === 0 ? null : <GoldFlash key={won} face={face} fontSize={fontSize} onOver={() => setWon(0)}>{children}</GoldFlash>;
}

/** Runs `react` as each trick comes to this seat, never for one it held already. */
function useTrickWon(taken: SharedValue<TakenBy | null>, seat: number, react: (nth: number) => void) {
  useAnimatedReaction(
    () => wonBy(taken.value, seat),
    (nth, before) => {
      if (nth !== 0 && before !== null && nth !== before) react(nth);
    }
  );
}

function GoldFlash({ face, fontSize, onOver, children }: NameLook & { onOver: () => void }) {
  const elapsed = useOwnedValue(0);
  const over = useRef(onOver);
  useEffect(() => {
    const end = () => over.current();
    elapsed.set(withTiming(GOLD.lasts, { duration: GOLD.lasts, easing: Easing.linear, reduceMotion: ReduceMotion.Never }, (finished) => {
      if (finished) scheduleOnRN(end);
    }));
  }, [elapsed]);
  const lit = useAnimatedStyle(() => ({ opacity: Math.max(0, Math.min(1, elapsed.value / GOLD.comes, (GOLD.lasts - elapsed.value) / GOLD.goes)) }));
  return (
    <Animated.View testID="seat-name-gold" pointerEvents="none" {...a11yHidden()} style={[StyleSheet.absoluteFill, seatStyles.goldName, lit]}>
      <TableText style={[seatStyles.name, NOTICE_FACES[face], seatStyles.gold, { fontSize }]} numberOfLines={1}>{children}</TableText>
    </Animated.View>
  );
}

/** The badge swells once as its seat comes down to one card, never for a seat first drawn holding one. */
function useLastSwell(last: boolean) {
  const reduceMotion = usePrefersReducedMotion();
  const at = useOwnedValue(1);
  const was = useRef(last);
  useEffect(() => {
    const fell = last && !was.current;
    was.current = last;
    if (!fell || reduceMotion) return;
    at.set(0);
    at.set(withDelay(Motion.duration.shift, withTiming(1, { duration: LAST_SWELL.lasts, easing: Easing.linear, reduceMotion: ReduceMotion.Never }), ReduceMotion.Never));
  }, [last, reduceMotion, at]);
  const height = useDerivedValue(() => Math.sin(Math.PI * at.value ** LAST_SWELL.early));
  const swell = useAnimatedStyle(() => ({ transform: [...evenly(1 + LAST_SWELL.by * height.value)] }));
  const glow = useAnimatedStyle(() => ({ opacity: height.value }));
  return { swell, glow };
}

export const OpponentSeat = memo(function OpponentSeat({
  place,
  at,
  nameLine,
  markLine,
  player,
  look,
  partner = false,
  isActive,
  waits = false,
  taken,
  landing,
  cardCount,
  passed = false,
  vacated = false,
  reconnecting,
  scale = 1,
  stands: standsAt,
  rises: risesBy,
  countdown,
  focusMode = false,
  dealArrivals,
  ending,
  seats = SEATS_MAX,
  coming,
  nameless = false,
  out,
  watched = false,
  lamps,
  ...marking
}: SlotMark & {
  /** The table's, whose swell and dip its figure answers. */
  lamps?: Lamps;
  /** The hand lies on the table beside it, before a viewer who only watches. */
  watched?: boolean;
  /** The round's ending clock, which a finished seat's medal shines on. */
  ending?: SharedValue<number>;
  /** How many sit at the table: its last place wins no medal. */
  seats?: number;
  place: OpponentSide;
  /** The medal's box, and the rooms of the seat's two lines (`seatLines`), in window points. */
  at: Rect;
  nameLine: SeatLine;
  markLine: SeatLine;
  player: Player;
  /** Who they are at this table (`figuresAt`). */
  look: FigureOf;
  /** Plays on the viewer's side. */
  partner?: boolean;
  isActive: boolean;
  /** Somebody else is on move. */
  waits?: boolean;
  /** The last trick taken at the table, written as its cards reach their winner. */
  taken?: SharedValue<TakenBy | null>;
  landing?: SharedValue<LandingSignal>;
  cardCount?: number;
  /** This seat has passed in the round on the table. */
  passed?: boolean;
  /** The seat is a human's that left, played on by the engine. */
  vacated?: boolean;
  /** The seat's own disconnect countdown, for the whole grace. */
  reconnecting?: { seconds: number; resetKey: string };
  /** The table's own scale. */
  scale?: number;
  /** The one its player and their hand are drawn at (`TableLayout.stands`); the table's own where none is given. */
  stands?: number;
  /** How much higher its player stands while on move (`TableLayout.rises`). */
  rises?: number;
  /** The turn window, given to the seat on the clock only, which sweeps its own rim. */
  countdown?: SeatCountdown;
  /** Cards only: the name, the marks and the card count fall away. */
  focusMode?: boolean;
  /** While a deal runs, when each of this seat's cards lands — see useArrivedCount. */
  dealArrivals?: DealArrivals;
  /** Where the seat comes from, at a table that opens out of a room. */
  coming?: SeatComing;
  /** Something open lies over its name. */
  nameless?: boolean;
  /** Where its player stands while the round's podium is up. */
  out?: SeatOut;
}) {
  const { t, locale } = useTranslation();
  const arrived = useArrivedCount(dealArrivals);
  const held = cardCount ?? player.hand.length;
  const cards = Math.min(held, arrived);
  const finishPos = wentOutAt(player, held);
  const still = useSharedValue(NO_LANDING);
  const none = useSharedValue<TakenBy | null>(null);
  const mark = markOf(marking);
  const lit = seatLit(isActive, mark);
  const hand = finishPos === undefined ? cards : 0;
  const u = keyScale(scale);
  const stands = standsAt ?? scale;
  const rises = risesBy ?? (place === "top" ? 0 : seatRise(scale));

  // Priced from the hand it is dealt, not the cards landed so far: the name keeps one place through the deal.
  const counts = finishPos === undefined ? held > 0 : placementMetal(finishPos, seats) === null;
  const osFontScale = PixelRatio.getFontScale();
  const nameSet = seatNameSet(scale);
  const says: SeatMarkState | null = !marksSeat(markLine, scale) ? null : reconnecting ? { kind: "away" } : passed ? { kind: "passed" } : null;
  const { rect: row, size: nameSize } = seatNameRow(roomBeside(besidePartner(nameLine, partner, scale), says, scale, locale, osFontScale), player.name, counts ? held : null, scale, locale, osFontScale);
  const under = says && seatMarkRow(markLine, row, says, scale, locale, osFontScale).rect;
  const words = { justifyContent: place === "top" ? "flex-start" : "center" } as const;
  const come = useSeatComing(coming, at);
  const standing = useStanding(coming);
  const away = useSeatOut(out, at);
  const ring = (
    <SeatRing
      name={player.name}
      seat={marking.seat ?? -1}
      isActive={isActive}
      waits={waits}
      passed={passed}
      taken={taken ?? none}
      landing={landing ?? still}
      finishPos={finishPos}
      scale={stands}
      rise={rises}
      countdown={countdown}
      mark={mark}
      side={place}
      look={look}
      ending={ending}
      seats={seats}
      away={reconnecting}
      partner={partner}
      holdsOne={held === 1}
      lamps={lamps}
    />
  );
  return (
    <Animated.View testID={watched ? "watched-seat" : place === "top" ? "top-seat" : `side-seat-${place}`} {...a11yHidden(out !== undefined)} style={[!!reconnecting && seatStyles.seatDim, coming && come, out && away]}>
      {(reconnecting !== undefined || vacated) && <SeatAwaySpoken username={player.name} returning={reconnecting !== undefined} />}
      {hand > 0 && !watched && <HeldHand count={hand} side={place} scale={stands} held={held} dealing={hand < held} onTurn={isActive} passed={passed} />}
      {watched ? <View style={{ transformOrigin: "top left", transform: [...evenly(at.w / seatDisc(scale))] }}>{ring}</View> : ring}
      {!focusMode && partner && (
        <Animated.View
          testID="seat-partner"
          pointerEvents="none"
          {...a11yGroup(t("seat.partnerA11yLabel", { name: player.name }))}
          style={[seatStyles.words, { left: nameLine.left - at.x, top: row.y - at.y, height: row.h }, coming && standing]}
        >
          <Ionicons name="people-outline" size={tableFontSize(IconSize.m, u)} color={TableLook.ivory} {...a11yHidden()} />
        </Animated.View>
      )}
      {!focusMode && (
        <Animated.View
          testID="seat-line"
          pointerEvents="none"
          style={[seatStyles.words, words, { left: row.x - at.x, top: row.y - at.y, width: row.w, height: row.h }, coming && standing]}
        >
          {/* A view of its own: on the web the arrival's opacity is written over any other of the line's. */}
          <View style={[seatStyles.line, nameless && seatStyles.covered]}>
          <View style={seatStyles.named}>
          <TableText
            testID="seat-name"
            {...({ dataSet: { lit: String(lit) } } as TextProps)}
            style={[seatStyles.name, NOTICE_FACES[nameSet.face], { fontSize: nameSize }]}
            numberOfLines={1}
          >
            {player.name}
          </TableText>
          <GoldName taken={taken ?? none} seat={marking.seat ?? -1} face={nameSet.face} fontSize={nameSize}>{player.name}</GoldName>
          </View>
          {counts && (cards > 0 || finishPos !== undefined ? (
            <SeatCount cards={cards} last={finishPos === undefined && held === 1} place={finishPos} scale={scale} />
          ) : (
            <View style={{ flexShrink: 0, width: (SEAT_COUNT.gap + seatCountBox(held === 1).w) * u }} />
          ))}
          </View>
        </Animated.View>
      )}
      {!focusMode && says && under && (
        <View pointerEvents="none" {...a11yHidden(says.kind === "away")} style={[seatStyles.words, words, { left: under.x - at.x, top: under.y - at.y, width: under.w, height: under.h }]}>
          {says.kind === "away" ? <AwayMark scale={u} /> : <PassedMark scale={u} />}
        </View>
      )}
    </Animated.View>
  );
}, propsEqualExcept({ player: sameData }));

// ─── Styles ───────────────────────────────────────────────────────────────────

/** The medal's own dark rim, in a partner's ivory. */
const PARTNER_RIM = 3;
const COUNT_FS = 14;
const LAST_FS = 16;
const LAST_EDGE = 1.5;
/** Up fast and down slowly: `early` bends the half wave towards its start. */
const LAST_SWELL = { lasts: 620, early: 0.55, by: 0.38, glow: 14, spread: 3 };
const COUNT_RADIUS = 5;

const seatStyles = StyleSheet.create({
  // Not far enough to cost the card count its legibility — that is the most
  // important thing on the seat.
  seatDim: { opacity: SEAT_AWAY },
  words: { position: "absolute", flexDirection: "row", alignItems: "center" },
  line: { flexDirection: "row", alignItems: "center", flexShrink: 1 },
  covered: { opacity: 0 },
  name: { color: TableLook.ivory },
  named: { flexShrink: 1 },
  goldName: { justifyContent: "center" },
  gold: { color: TableLook.gold },
  ring: { position: "absolute", top: 0 },
  ringClip: { position: "absolute", top: 0, overflow: "hidden" },
  partnerRim: { position: "absolute", borderColor: TableLook.ivory },
  goldRing: { position: "absolute", borderColor: TableLook.gold },
  medal: { position: "absolute" },
  seconds: { position: "absolute", bottom: 0, justifyContent: "center" },
  count: { flexShrink: 0, alignItems: "center", justifyContent: "center", backgroundColor: TableLook.ivory },
  // It swells away from the name before it.
  countLast: { backgroundColor: LastCard.fill, borderColor: LastCard.edge, transformOrigin: "left center" },
  countText: { fontFamily: Font.tableBold, color: TableLook.onIvory, fontVariant: ["tabular-nums"] },
  countTextLast: { color: LastCard.ink },
});
