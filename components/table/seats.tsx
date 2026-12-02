import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Platform, View, StyleSheet, type TextProps, type TextStyle, type ViewProps } from "react-native";
import { TableText } from "./TableText";
import { PassedMark, ReconnectingMark, VacatedMark } from "./notices/seatMarks";
import { mockupPx, NOTICE_FACES, seatBadgeH, type SeatBadge } from "./noticeModel";
import {
  FAN_DRAWN_CARDS,
  drawnDisc,
  seatGap,
  seatLabelH,
  seatBadgeSlot,
  seatNameRise,
  SEAT_LABEL_ALIGN,
  seatAnchor,
  seatLabelLeft,
  seatLabelW,
  seatNameSet,
  OPP_LABEL_MAX_W,
  type OpponentSide,
} from "@/components/seatLayout";
import { FAN_LEAN_DEG, FAN_PERSPECTIVE, FAN_TURN, fanCounts, fanPoint, seatFanArc, seatLabelRise } from "@/components/fanGeometry";
import { fanBacks } from "./cardRects";
import { FanGlossSlot } from "./FanGlossSlot";
import { useCardTable, useStaticCardRects, type OwnedRects } from "./useCardRects";
import { passedSeats } from "@/components/passes";
import { handCountOf } from "@/shared/protocol";
import Animated, {
  useAnimatedStyle,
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
import { useClockFade } from "./useClockFade";
import type { CountdownClock } from "./countdown";
import type { RingFlash } from "./ExchangeLegs";
import Svg, { Path } from "react-native-svg";
import { LinearGradient } from "expo-linear-gradient";
import { CardView } from "@/components/CardView";
import type { ArcCard } from "@/components/tableArc";
import { BACK_SCALE, tableFontSize } from "@/components/cardFaceModel";
import { a11yGroup, a11yHidden } from "@/lib/a11y";
import { useTranslation } from "@/lib/i18n";
import { Colors, Font, LastCard, makeShadow, Motion, motionMs, Spacing, TEAM_RING, TeamColor, Tracking, withAlpha, type Team } from "@/lib/theme";
import { nameInitial } from "@/lib/game/initials";
import { placementMetal, positionLabel } from "@/lib/placement";
import { SEATS_MAX } from "@/shared/seats";
import { SEAT_MEDAL, SeatMedal } from "@/components/table/medal";
import { pulseRepeats, RING_PULSE_MS, urgentThresholdSeconds } from "@/components/turnTimerUi";
import { usePrefersReducedMotion } from "@/lib/accessibility";
import { repeatTimes, thereAndBack, useAmbient } from "@/lib/motion";
import type { Combination, Player } from "@/lib/game/gameEngine";
import { useRingProbe } from "@/lib/diagnostics";
import { webDeps } from "@/lib/platform";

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

// ─── CardFan ──────────────────────────────────────────────────────────────────
//
// Three opponents around a table, each seat the same construction rotated a
// quarter turn. The arc opens toward its own player — a bowl, not a dome — by
// flipping its own offsets; the container is never rotated for it, because the
// arc deliberately overflows its box and rotating the box would leave half of
// it empty and open a phantom gap between the avatar and the cards.

function FanBack({ id, rects, tracked, at, boxW, backScale, zIndex }: {
  id: string;
  rects: OwnedRects;
  tracked: boolean;
  at: ArcCard;
  boxW: number;
  backScale: number;
  zIndex: number;
}) {
  return (
    <View
      testID="seat-back"
      nativeID={`card-${id}`}
      style={{
        position: "absolute",
        zIndex,
        transform: [{ translateX: boxW / 2 + at.x }, { translateY: at.y }, { rotate: `${at.rot}deg` }],
      }}
    >
      <CardView
        card={{ id: "bk", suit: null, rank: "3", isJoker: false }}
        faceDown
        scale={backScale}
        rectKey={id}
        rects={rects}
        tracked={tracked}
      />
    </View>
  );
}

const CardFan = memo(function CardFan({
  count: seated,
  side,
  scale = 1,
}: {
  /** The seat's count; the thrown cards left it at the throw (ADR-0008). */
  count: number;
  side: OpponentSide;
  /** The table's own scale — the fan draws its backs at `scale * BACK_SCALE`. */
  scale?: number;
}) {
  const count = fanCounts(seated, FAN_DRAWN_CARDS[side]);
  const table = useCardTable();
  const drawn = useMemo(
    () =>
      table && count > 0
        ? fanBacks(fanPoint({ dx: table.seats[side].x, dy: table.seats[side].y }, side, scale, count), {
            side,
            count,
            backScale: scale * BACK_SCALE,
            leanDeg: FAN_LEAN_DEG,
            perspective: FAN_PERSPECTIVE,
          })
        : [],
    [table, side, count, scale]
  );
  const fanRects = useStaticCardRects(table, `fan:${side}:`, drawn);
  // Until the fan's gloss is drawn, and while the lamp glides, kicks or dims, each back draws its own.
  const [covered, setCovered] = useState(false);
  const ids = useMemo(() => Array.from({ length: count }, (_, i) => `fan:${side}:${i}`), [count, side]);
  if (count === 0) return null;

  const backScale = scale * BACK_SCALE;
  // A fan is never width-budgeted: the seat's own column bounds it, and it is the rise that binds.
  const full = seatFanArc(count, backScale);
  const bounds = full.bounds;

  // The wrapper is what the cards occupy once turned, so the seat's own row or
  // column reserves exactly that and the ring-to-fan gap is one number on all
  // three seats.
  const turn = FAN_TURN[side];
  const wrapW = turn === 0 ? bounds.w : bounds.h;
  const wrapH = turn === 0 ? bounds.h : bounds.w;

  const tilt = {
    position: "absolute" as const,
    width: full.box.w,
    height: full.box.h,
    left: wrapW / 2 - bounds.cx,
    top: wrapH / 2 - bounds.cy,
    transformOrigin: [bounds.cx, bounds.cy, 0],
    transform: [{ perspective: FAN_PERSPECTIVE * backScale }, { rotate: `${turn}deg` }, { rotateX: `${FAN_LEAN_DEG}deg` }],
  };

  return (
    <View style={{ width: wrapW, height: wrapH }}>
      <View style={tilt as never}>
        {full.cards.map((card, i) => (
          <FanBack key={i} id={`fan:${side}:${i}`} rects={fanRects} tracked={covered} at={card} boxW={full.box.w} backScale={backScale} zIndex={i} />
        ))}
      </View>
      {table ? (
        <FanGlossSlot tracks={table.tracks} felt={table.felt} drawn={drawn} cards={full.cards} box={full.box} backScale={backScale} tilt={tilt as never} onCover={setCovered} rects={fanRects} ids={ids} />
      ) : null}
    </View>
  );
}, (a, b) => a.side === b.side && a.scale === b.scale && fanCounts(a.count, FAN_DRAWN_CARDS[a.side]) === fanCounts(b.count, FAN_DRAWN_CARDS[b.side]));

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
// A seat is one dark disc with a gold rule around it: a chip on the cloth, not
// a photo. Everything the seat has to say rides on it — the initials in the
// middle, the cards left in a badge at its foot, and, while the seat is on
// move, the turn's own clock sweeping the rim.

/** How far the countdown ring stands off the disc, and how thick it is drawn. */
const RING_GAP = 4;
const RING_STROKE = 2;
/**
 * A turn signal the prototype has no equivalent for — deliberate, not an
 * unswept leftover of the port.
 */
const RING_PING_SCALE = 1.45;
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
}: {
  size: number;
  clock: CountdownClock;
  /** The seat has handed the turn on and the ring is fading where it stands. */
  leaving: boolean;
  scale: number;
  fade: SharedValue<number>;
}) {
  const stroke = RING_STROKE * scale;
  const box = size + RING_GAP * 2 * scale;
  const r = (box - stroke) / 2;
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
    const leftMs = Math.max(seconds * 1000 - ranMs, 0);
    const urgentFor = urgentThresholdSeconds(seconds);
    const calmMs = Math.max(Math.max(seconds - urgentFor, 0) * 1000 - ranMs, 0);
    // The delay is the clock itself, not motion: under the system's reduced
    // motion Reanimated would skip it and turn the ring red at once.
    urgent.value = withDelay(
      calmMs,
      withTiming(1, { duration: motionMs("shift", reduceMotion) }),
      ReduceMotion.Never
    );
    if (!reduceMotion) {
      swept.value = withTiming(1, { duration: leftMs, easing: Easing.linear });
      const dim = { duration: RING_PULSE_MS / 2, easing: Easing.inOut(Easing.sin) };
      const urgentMs = urgentFor * 1000;
      const beats = repeatTimes(withSequence(withTiming(RING_PULSE_LOW, dim), withTiming(1, dim)), pulseRepeats(urgentMs, leftMs));
      if (beats !== null) pulse.value = withDelay(calmMs, beats, ReduceMotion.Never);
    }
    return () => {
      cancelAnimation(swept);
      cancelAnimation(urgent);
      cancelAnimation(pulse);
      pulse.value = 1;
    };
  }, [key, seconds, held, reduceMotion, swept, urgent, pulse, elapsedMs]);

  // Each half of the ring turns out of its own clip, clockwise from twelve
  // o'clock: a transform the compositor runs, where an animated stroke prop
  // re-rasterises the SVG every frame.
  const rightTurn = useAnimatedStyle(() => ({
    transform: [{ rotate: `${Math.min(swept.value, 0.5) * 360}deg` }],
  }));
  const leftTurn = useAnimatedStyle(() => ({
    transform: [{ rotate: `${Math.max(swept.value - 0.5, 0) * 360}deg` }],
  }));
  // One style per view: an animated style drives only one of the views it is given.
  const rightRed = useAnimatedStyle(() => ({ opacity: urgent.value }));
  const leftRed = useAnimatedStyle(() => ({ opacity: urgent.value }));
  const rightGold = useAnimatedStyle(() => ({ opacity: 1 - urgent.value }));
  const leftGold = useAnimatedStyle(() => ({ opacity: 1 - urgent.value }));
  const pulseStyle = useAnimatedStyle(() => ({ opacity: pulse.value * fade.value }));
  const c = box / 2;
  const arc = (d: string, colour: string) => (
    <Svg width={box} height={box}>
      <Path d={d} stroke={colour} strokeWidth={stroke} strokeLinecap="round" fill="none" />
    </Svg>
  );
  // Two arcs cross-faded rather than one recoloured, for the same reason the
  // sweep is a transform: opacity composites, an animated stroke re-rasterises.
  const half = (d: string, gold: typeof rightGold, red: typeof rightRed, testID: string) => (
    <>
      <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, gold]}>{arc(d, Colors.goldLit)}</Animated.View>
      <Animated.View testID={testID} pointerEvents="none" style={[StyleSheet.absoluteFill, red]}>
        {arc(d, Colors.danger)}
      </Animated.View>
    </>
  );

  return (
    <Animated.View
      testID="seat-turn-clock"
      pointerEvents="none"
      style={[
        seatStyles.ring,
        { top: -RING_GAP * scale, left: -RING_GAP * scale, width: box, height: box },
        pulseStyle,
      ]}
    >
      <View style={[seatStyles.ringClip, { left: c, width: c, height: box }]}>
        <Animated.View
          testID="seat-turn-clock-right"
          style={[seatStyles.ring, { left: -c, width: box, height: box }, rightTurn]}
        >
          {half(`M ${c} ${c - r} A ${r} ${r} 0 0 1 ${c} ${c + r}`, rightGold, rightRed, "seat-turn-clock-urgent-right")}
        </Animated.View>
      </View>
      <View style={[seatStyles.ringClip, { left: 0, width: c, height: box }]}>
        <Animated.View
          testID="seat-turn-clock-left"
          style={[seatStyles.ring, { left: 0, width: box, height: box }, leftTurn]}
        >
          {half(`M ${c} ${c + r} A ${r} ${r} 0 0 1 ${c} ${c - r}`, leftGold, leftRed, "seat-turn-clock-urgent-left")}
        </Animated.View>
      </View>
    </Animated.View>
  );
}

/** One full brighten-and-fade cycle of the focus-mode breathing ring. */
const BREATHE_MS = 3400;
const BREATHE = thereAndBack({ opacity: 0.35 }, { opacity: 1 });
const BREATHE_RESTING = { opacity: 0.35 };
const BREATHE_OFF = { opacity: 0 };
const BREATHE_GLOW = 30;

function SeatRing({
  name,
  isActive,
  cardCount,
  held,
  finishPos,
  scale,
  countdown,
  focusMode = false,
  mark,
  side,
  team,
  ending,
  seats,
}: {
  ending?: SharedValue<number>;
  seats: number;
  name: string;
  isActive: boolean;
  side: OpponentSide;
  /** In teams mode, the seat's team: a ring inside the disc in its colour, the disc its plate. */
  team?: Team;
  cardCount: number;
  /** The seat's real hand, where `cardCount` is only what a running deal has landed so far. */
  held: number;
  finishPos?: number;
  scale: number;
  /** The turn window, on the seat that is on move. Absent on every other seat. */
  countdown?: SeatCountdown;
  /** The felt and this ring are what carry the turn — everything else on the seat is quiet. */
  focusMode?: boolean;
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

  const pingStyle = useAnimatedStyle(() => ({
    opacity: pingOpacity.value,
    transform: [{ scale: pingScale.value }],
  }));

  // Focus mode strips every other turn signal off the felt, so the ring on
  // move has to carry that on its own — a slow breathe, on a loop for as
  // long as the turn lasts, not a one-shot like the ping above.
  const breathing = isActive && focusMode;
  const breatheStyle = useAmbient(breathing ? { keyframes: BREATHE, duration: BREATHE_MS } : null);

  const { t } = useTranslation();
  const size = drawnDisc(scale);
  const lastCard = finishPos === undefined && held === 1;
  const badge = SEAT_BADGE * (lastCard ? LAST_CARD_BADGE : 1) * scale;
  const metal = finishPos === undefined ? null : placementMetal(finishPos, seats);
  const showCount = !metal && (finishPos !== undefined || (!focusMode && cardCount > 0));
  const outer = side === "left" ? { left: -badge / 2 } : { right: -badge / 2 };
  // A seat drawn already out keeps its medal still; one that holds cards again has its next medal struck.
  const [restored, setRestored] = useState(finishPos !== undefined);
  if (restored && finishPos === undefined) setRestored(false);
  const medalReach = (-SEAT_MEDAL * scale) / 2;
  return (
    <View ref={probe} testID="seat-ring" {...({ dataSet: { seatLit: String(lit) } } as ViewProps)} style={{ width: size, height: size }}>
      <Animated.View
        testID="seat-ring-ping"
        pointerEvents="none"
        style={[
          seatStyles.ringPing,
          { width: size, height: size, borderRadius: size / 2, borderWidth: RING_STROKE * scale },
          pingStyle,
        ]}
      />
      <Animated.View
        testID="seat-ring-breathe"
        pointerEvents="none"
        style={[
          { position: "absolute", width: size, height: size, borderRadius: size / 2 },
          makeShadow(Colors.goldLit, 0, 0, 0.6, BREATHE_GLOW * scale, 0),
          breathing ? BREATHE_RESTING : BREATHE_OFF,
          breatheStyle,
        ]}
      />
      <LinearGradient
        // The lamp is overhead and to the left of everything on this table.
        start={{ x: 0.3, y: 0.25 }}
        end={{ x: 1, y: 1 }}
        colors={SEAT_DISC_FILL}
        testID="seat-disc"
        style={[
          seatStyles.disc,
          lit && seatStyles.discActive,
          { width: size, height: size, borderRadius: size / 2 },
          lit
            ? makeShadow(Colors.goldLit, 0, 0, SEAT_GLOW.opacity, mockupPx(SEAT_GLOW.blur, scale), 0)
            : makeShadow(Colors.shadow, 0, SEAT_SHADOW_Y * scale, 0.62, SEAT_SHADOW * scale, 0),
        ]}
      >
        {team && (
          <View
            testID="seat-team-ring"
            pointerEvents="none"
            style={[
              seatStyles.teamRing,
              { top: TEAM_RING_INSET * scale, right: TEAM_RING_INSET * scale, bottom: TEAM_RING_INSET * scale, left: TEAM_RING_INSET * scale, borderRadius: size / 2, borderWidth: TEAM_RING * scale, borderColor: TeamColor[team] },
            ]}
          />
        )}
        <TableText style={[seatStyles.discInitials, { fontSize: tableFontSize(SEAT_INITIAL_FS, scale) }]}>
          {nameInitial(name)}
        </TableText>
      </LinearGradient>
      {clock.shown && (
        <CountdownRing
          size={size}
          clock={clock.shown}
          leaving={!countdown}
          scale={scale}
          fade={clock.opacity}
        />
      )}
      {metal && finishPos !== undefined && (
        <View
          testID="seat-medal"
          {...a11yGroup(t("seat.finishedA11yLabel", { position: positionLabel(finishPos, t) }))}
          style={[seatStyles.medal, { bottom: medalReach }, side === "left" ? { left: medalReach } : { right: medalReach }]}
        >
          <SeatMedal place={finishPos} metal={metal} scale={scale} arrives={!restored} ending={ending} />
        </View>
      )}
      {showCount && (
        <View
          testID="seat-card-count"
          style={[
            seatStyles.countBubble,
            finishPos !== undefined && seatStyles.countBubbleFinished,
            lastCard && seatStyles.countBubbleLast,
            { minWidth: badge, height: badge, borderRadius: badge / 2, bottom: -badge / 2 },
            outer,
            lastCard && makeShadow(LastCard.glow, 0, 0, LAST_CARD_GLOW.opacity, mockupPx(LAST_CARD_GLOW.blur, scale) * LAST_CARD_BADGE, 0),
          ]}
        >
          {finishPos !== undefined ? (
            <View {...a11yGroup(t("seat.finishedA11yLabel", { position: positionLabel(finishPos, t) }))}>
              <TableText testID="seat-finish-place" {...a11yHidden()} style={[seatStyles.countBubbleText, { fontSize: tableFontSize(SEAT_BADGE_FS, scale) }]}>
                {positionLabel(finishPos, t)}
              </TableText>
            </View>
          ) : (
            <TableText
              style={[
                seatStyles.countBubbleText,
                lastCard && seatStyles.countBubbleTextLast,
                { fontSize: tableFontSize(SEAT_BADGE_FS, scale) },
              ]}
            >
              {cardCount}
            </TableText>
          )}
        </View>
      )}
    </View>
  );
}

// ─── SeatBadges ───────────────────────────────────────────────────────────────

function SeatBadges({
  badge,
  reconnecting,
  name,
  scale,
  room,
}: {
  badge: SeatBadge;
  reconnecting?: { seconds: number; resetKey: string };
  name: string;
  scale: number;
  room: number;
}) {
  return (
    <View style={seatStyles.seatBadgeRow}>
      {badge === "reconnecting" && reconnecting ? (
        <ReconnectingMark seconds={reconnecting.seconds} resetKey={reconnecting.resetKey} scale={scale} room={room} />
      ) : (
        <VacatedMark username={name} scale={scale} room={room} />
      )}
    </View>
  );
}

// ─── OpponentSeat ─────────────────────────────────────────────────────────────

export const OpponentSeat = memo(function OpponentSeat({
  place,
  player,
  isActive,
  cardCount,
  passed = false,
  vacated = false,
  reconnecting,
  scale = 1,
  countdown,
  focusMode = false,
  dealArrivals,
  nameInset = 0,
  badgeRoom = Infinity,
  ending,
  seats = SEATS_MAX,
  ...marking
}: SlotMark & {
  /** The round's ending clock, which a finished seat's medal shines on. */
  ending?: SharedValue<number>;
  /** How many sit at the table: its last place wins no medal. */
  seats?: number;
  place: OpponentSide;
  player: Player;
  isActive: boolean;
  cardCount?: number;
  /** This seat has passed in the round on the table. */
  passed?: boolean;
  /** The seat is a human's that left, played on by the engine. */
  vacated?: boolean;
  /** The seat's own disconnect countdown, for the whole grace. */
  reconnecting?: { seconds: number; resetKey: string };
  /** The table's own scale — the seat's fan draws its backs at `scale * BACK_SCALE`. */
  scale?: number;
  /** The turn window, given to the seat on the clock only, which sweeps its own rim. */
  countdown?: SeatCountdown;
  /** Cards only: the name, the badges and the card count fall away. */
  focusMode?: boolean;
  /** While a deal runs, when each of this seat's cards lands — see useArrivedCount. */
  dealArrivals?: DealArrivals;
  /** A side seat's name slides this far inboard of the disc's outer edge (`sideNameInset`). */
  nameInset?: number;
  /** How wide the seat's badge may run (`layout.badgeRoom`). */
  badgeRoom?: number;
}) {
  const arrived = useArrivedCount(dealArrivals);
  const held = cardCount ?? player.hand.length;
  const displayed = Math.min(held, arrived);
  const wentOut = wentOutAt(player, held);
  const mark = markOf(marking);
  const top = place === "top";
  return (
    <View
      testID={top ? "top-seat" : `side-seat-${place}`}
      style={[
        top
          ? [seatStyles.topOppSlot, { paddingTop: seatLabelH(scale) }]
          : [seatStyles.sideOppSlot, place === "left" ? seatStyles.sideLeft : seatStyles.sideRight],
        { gap: seatGap(scale) },
        !!reconnecting && seatStyles.seatDim,
      ]}
    >
      <SeatWho
        name={player.name}
        team={player.team}
        isActive={isActive}
        count={displayed}
        held={held}
        finishPos={wentOut}
        passed={passed}
        vacated={vacated}
        reconnecting={reconnecting}
        scale={scale}
        countdown={countdown}
        place={place}
        nameInset={nameInset}
        badgeRoom={badgeRoom}
        focusMode={focusMode}
        mark={mark}
        ending={ending}
        seats={seats}
      />
      {wentOut === undefined && displayed > 0 && <CardFan count={displayed} side={place} scale={scale} />}
    </View>
  );
});

// ─── SeatWho ──────────────────────────────────────────────────────────────────

/**
 * A seat's avatar with its name and badges floating above it, out of flow.
 * Out of flow is the point: the label is the only part of a seat whose height
 * varies, and in flow it would push the fan a different distance from the ring
 * on the seat that happens to carry a bot badge — so the ring-to-fan gap has
 * to be the same number on all three seats, or it is guesswork.
 */
function SeatWho({
  name,
  team,
  isActive,
  count,
  held,
  finishPos,
  passed,
  vacated = false,
  reconnecting,
  scale,
  countdown,
  place,
  nameInset = 0,
  badgeRoom = Infinity,
  focusMode = false,
  mark,
  ending,
  seats,
}: {
  ending?: SharedValue<number>;
  seats: number;
  name: string;
  team?: Team;
  isActive: boolean;
  mark?: SeatMark;
  count: number;
  held: number;
  finishPos?: number;
  passed: boolean;
  /** The seat is a human's that left, played on by the engine. */
  vacated?: boolean;
  /** The seat's own disconnect countdown, for the whole grace. */
  reconnecting?: { seconds: number; resetKey: string };
  scale: number;
  countdown?: SeatCountdown;
  /** Which seat this is. Its label's edge pins to the disc by `seatAnchor`: the top seat centres, a side seat sits flush against its own column. */
  place: OpponentSide;
  nameInset?: number;
  /** How wide the seat's badge may run (`layout.badgeRoom`). */
  badgeRoom?: number;
  focusMode?: boolean;
}) {
  const anchor = seatAnchor(place);
  const disc = drawnDisc(scale);
  const lit = seatLit(isActive, mark);
  const labelW = seatLabelW(anchor, scale);
  const labelLeft = seatLabelLeft(anchor, scale, nameInset);
  const nameSet = seatNameSet(scale);
  const badge: SeatBadge | undefined = reconnecting ? "reconnecting" : vacated ? "vacated" : undefined;
  const badgeH = seatBadgeH(badge, scale);
  const rise = seatLabelRise(place, scale);
  const slot = seatBadgeSlot(place, scale, nameInset, badgeH, rise, badgeRoom);
  return (
    <View style={seatStyles.who}>
      {!focusMode && (
        <View style={[seatStyles.whoLabel, { width: labelW, left: labelLeft, bottom: disc + seatNameRise(place, scale, badgeH, rise), alignItems: SEAT_LABEL_ALIGN[anchor] }]} pointerEvents="none">
          <TableText
            testID="seat-name"
            {...({ dataSet: { lit: String(lit) } } as TextProps)}
            style={[
              seatStyles.oppName,
              NOTICE_FACES[nameSet.face],
              // The cap rides the scale the glyphs do; fixed, it ellipsises
              // every name above a phone's own scale.
              {
                fontSize: nameSet.size,
                letterSpacing: nameSet.tracking,
                maxWidth: labelW,
              },
              lit && seatStyles.oppNameActive,
            ]}
            numberOfLines={1}
          >
            {name}
          </TableText>
        </View>
      )}
      {!focusMode && badge && (
        <View style={[seatStyles.whoLabel, { width: slot.width, left: slot.left, bottom: disc - slot.top - badgeH, alignItems: slot.align }]} pointerEvents="none">
          <SeatBadges badge={badge} reconnecting={reconnecting} name={name} scale={scale} room={slot.width} />
        </View>
      )}
      <SeatRing
        name={name}
        isActive={isActive}
        cardCount={count}
        held={held}
        finishPos={finishPos}
        scale={scale}
        countdown={countdown}
        focusMode={focusMode}
        mark={mark}
        side={place}
        team={team}
        ending={ending}
        seats={seats}
      />
      {passed && !focusMode && <PassedMark side={place === "top" ? "top" : "side"} disc={disc} scale={scale} />}
    </View>
  );
}

// ─── Styles ───────────────────────────────────────────────────────────────────

/** How far a seat recedes while its player is reconnecting. */
const SEAT_DIM_OPACITY = 0.62;
/** The count badge's own diameter, and the digit inside it, at scale 1. */
const SEAT_BADGE = 18;
const SEAT_BADGE_FS = 11;
const LAST_CARD_BADGE = 1.25;
/** `.badge.last`'s glow in mockup px, before the badge's own growth. */
const LAST_CARD_GLOW = { blur: 10, opacity: 0.6 } as const;
// A text shadow does not stack, and the lit name's glyphs are too thin for one to darken the felt
// between them: the web repeats the layer, native keeps the one.
const HALO_BLUR = 4;
const HALO_ALPHA = 0.6;
const HALO_LAYERS = 8;
const SEAT_NAME_HALO: TextStyle =
  Platform.OS === "web"
    ? ({ textShadow: Array(HALO_LAYERS).fill(`0 0 ${HALO_BLUR}px ${withAlpha(Colors.shadow, HALO_ALPHA)}`).join(", ") } as TextStyle)
    : { textShadowColor: withAlpha(Colors.shadow, HALO_ALPHA), textShadowOffset: { width: 0, height: 0 }, textShadowRadius: HALO_BLUR };
/** The disc's seated shadow, and the glow that replaces it on the seat on move. */
const SEAT_SHADOW = 9;
const SEAT_SHADOW_Y = 3;
const SEAT_GLOW = { blur: 14, opacity: 0.35 } as const;
/** The initial in the middle of the disc. */
const SEAT_INITIAL_FS = 13;
const SEAT_DISC_FILL = [Colors.seatDisc, Colors.seatDiscDeep] as const;
/** The team ring, inside the disc's rim so the gold rim and the turn's sweep outside it stay the turn's alone. */
const TEAM_RING_INSET = 2.5;

const seatStyles = StyleSheet.create({
  // The fan sits between the player and the table, never above them: the top
  // seat stacks avatar-then-fan down the screen, and each side seat is the
  // same construction turned a quarter. The gap is one number for all three,
  // and it rides the table's scale, so it is passed in rather than set here.
  topOppSlot: {
    alignItems: "center",
    justifyContent: "flex-start",
  },
  sideOppSlot: { alignItems: "center", justifyContent: "center" },
  sideLeft: { flexDirection: "row" },
  sideRight: { flexDirection: "row-reverse" },
  // Not far enough to cost the card count its legibility — that is the most
  // important thing on the seat.
  seatDim: { opacity: SEAT_DIM_OPACITY },

  who: { alignItems: "center", justifyContent: "center" },
  // Out of flow, so a badge cannot lengthen the column and move the fan. The
  // caller supplies width and both insets in points, worked out from the disc
  // it hangs over — centring it on a percentage translate instead leaves the
  // label beside the disc on any renderer that does not resolve one.
  // The rows come from `seatNameRise` and `seatBadgeSlot`, which `tableRects` reads too.
  whoLabel: { position: "absolute" },

  // Bare on the felt, as the mockup's `.nm`: unlit, its ink is held to 4.5:1 over
  // the felt behind it by tests/e2e/seatNameContrast.spec.ts.
  oppName: {
    color: withAlpha(Colors.text, 0.75),
    maxWidth: OPP_LABEL_MAX_W,
    textAlign: "center",
  },
  oppNameActive: { color: Colors.goldLit, ...SEAT_NAME_HALO },

  seatBadgeRow: { flexDirection: "row" },

  disc: {
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: Colors.goldSoft,
  },
  discActive: { borderColor: Colors.goldLitDisc },
  teamRing: { position: "absolute" },
  discInitials: {
    fontFamily: Font.rajdhaniBold,
    color: Colors.text,
    letterSpacing: Tracking.title,
  },
  ring: { position: "absolute", top: 0 },
  ringClip: { position: "absolute", top: 0, overflow: "hidden" },
  ringPing: {
    position: "absolute",
    borderColor: Colors.goldStrong,
  },
  medal: { position: "absolute" },
  countBubble: {
    position: "absolute",
    backgroundColor: Colors.seatBadge,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: Spacing.xxs,
    borderWidth: 1,
    borderColor: Colors.goldStrong,
  },
  countBubbleFinished: {
    backgroundColor: Colors.goldMuted,
    borderColor: Colors.gold,
  },
  countBubbleText: {
    fontFamily: Font.rajdhaniBold,
    color: Colors.gold,
    fontVariant: ["tabular-nums"],
  },
  countBubbleLast: {
    backgroundColor: LastCard.fill,
    borderColor: LastCard.edge,
  },
  countBubbleTextLast: {
    color: LastCard.ink,
  },
});
