import { Fragment, memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Platform, View, StyleSheet } from "react-native";
import Animated, {
  useAnimatedReaction,
  useAnimatedStyle,
  useDerivedValue,
  useSharedValue,
  withTiming,
  withSequence,
  Easing,
  cancelAnimation,
  FadeOut,
  ReduceMotion,
  type SharedValue,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { CardView } from "@/components/CardView";
import { CardGlow, Colors, RoundMoment, motionMs, Shadow, Layer } from "@/lib/theme";
import { usePrefersReducedMotion } from "@/lib/accessibility";
import { useOwnedValue } from "@/lib/motion";
import { traceOnset, useTraceSource } from "@/lib/e2eTrace";
import { DIAGNOSTICS, diag } from "@/lib/diagnostics";
import { readFlightFromDom } from "./flightTrace";
import type { Card, Combination, LastMove } from "@/lib/game/gameEngine";
import { CARD_W, CARD_H, FIELD_SCALE, cardRadius } from "@/components/cardFaceModel";
import { seatDirection, type FlyDirection } from "@/components/seatLayout";
import { bombDark, isBombTier, knockOf, landingTier, LAND_WOBBLE_MS, landWobble, playForce, throwHeight, type PlayForce } from "@/components/impact";
import { comboKey } from "@/components/passes";
import { moveSince } from "@/lib/game/moves";
import { fanCard, readThrownPlay } from "@/components/table/throws";
import { PILE_MIN_H, type Seating, type TableLayout } from "@/components/tableLayout";
import { clearTrick, NO_TRICK, playOnto, roleOf, sweepEnded, sweepTrick, topPlay, type PlayRole, type Trick, type TrickPlay } from "./trick";
import { cardLandsMs, flightAir, flightPose, leanTo, pileSlots, type CardFrom } from "@/components/flightPose";
import { TrickWinnerMark } from "./notices/pileNotices";
import { noticeTiming, pileNoteBelowPile } from "./noticeModel";
import { a11yHidden } from "@/lib/a11y";
import { landingPulsesFor } from "@/lib/device/moments";
import { AT_REST, flightSpec, inBackground, useFlightClock, type FlightClock, type FlightSpec, type LandingPayload, type LandingSignal } from "./useFlightClock";
import { useLandingReaction } from "./useLandingReaction";
import type { TableTimeline } from "./tableTimeline";
import { designRect, pileCard, type GroupPose, type WobblePose } from "./cardRects";
import { useCardRect, useCardTable, type HandPoses } from "./useCardRects";
import { pileGroupZ } from "./pileOrder";

/**
 * Where a combination's cards sit on the felt, the flight's own slots. A
 * combination mid-throw and the same combination the frame after it lands are
 * one call, so it cannot shift as it arrives.
 */
function fieldSlots(n: number, dir: FlyDirection, cardScale: number, roomW: number) {
  const w = CARD_W(cardScale);
  const h = CARD_H(cardScale);
  const slots = leanTo(dir, pileSlots(n, w, roomW, h), w);
  const span = n > 1 ? slots[n - 1].x - slots[0].x : 0;
  return { slots, w, h, boxW: span + w };
}

/** A play still in the air: what it lands with, from `usePileFlight`. */
export interface Flight extends TrickPlay {
  force: PlayForce;
  landing: LandingPayload;
  roundOver: boolean;
  /** Thrown while no frames were drawn (`inBackground`). */
  hidden: boolean;
}

interface Report {
  start: (key: string, landsAt: number, endsAt: number) => void;
  touch: (key: string, at: number) => void;
  end: (key: string) => void;
  clock: (key: string, clock: FlightClock) => void;
}

interface SweepMotion {
  travel: SharedValue<number>;
  fade: SharedValue<number>;
  to: { dx: number; dy: number };
}

/** A taken trick's size as it reaches its winner's hand, and how much of the way it goes at full strength. */
const SWEEP_SCALE = 0.45;
const SWEEP_SOLID = 0.55;
const SWEEP_EASING = Easing.inOut(Easing.quad);

/** The beaten play's place behind the one that beat it, in shares of a card from that one's corner, and what a hard landing adds to it. */
const BEATEN = { x: 0.3, y: 0.15, deg: 4 };
const KNOCKED = { x: 0.55, y: 0.06, deg: 10 };
/** How much of that a knocked play keeps once it has come to rest, and how much less of a turn each card more takes. */
const KNOCK_REST = 0.3;
const TURN_PER_CARD = 0.2;
const KNOCK_EASING = Easing.out(Easing.cubic);
const BEATEN_SHADE = "rgba(0,0,0,0.2)";

/** `under`: 1 lying beaten; `knock`: how far past that it was struck; `gone`: 1 covered by a second play and out of sight. */
interface GroupMotion {
  sweep: SweepMotion | null;
  under: SharedValue<number>;
  knock: SharedValue<number>;
  gone: SharedValue<number>;
  drawn: SharedValue<boolean>;
  /** `beyond`: how far the play over it reaches past its side, in points. */
  card: { w: number; h: number; n: number; beyond: number };
}

function groupPose(g: GroupMotion): GroupPose & { opacity: number } {
  "worklet";
  const t = g.sweep ? g.sweep.travel.value : 0;
  const fade = g.sweep ? g.sweep.fade.value : 0;
  const { w, h, n, beyond } = g.card;
  const under = g.under.value * (1 - t);
  const knock = g.knock.value * (1 - t);
  return {
    tx: t * (g.sweep?.to.dx ?? 0) - under * beyond - (under * BEATEN.x + knock * KNOCKED.x) * w,
    ty: t * (g.sweep?.to.dy ?? 0) - (under * BEATEN.y + knock * KNOCKED.y) * h,
    scale: 1 - t * (1 - SWEEP_SCALE),
    drop: 0,
    rot: -(under * BEATEN.deg + knock * KNOCKED.deg) / (1 + TURN_PER_CARD * (n - 1)),
    opacity: (1 - fade) * (1 - g.gone.value),
  };
}

function wobbleAt(elapsed: number, end: number, still: boolean): WobblePose {
  "worklet";
  const { scale, rotate } = landWobble(still ? 0 : Math.min(1, Math.max(0, (elapsed - end) / LAND_WOBBLE_MS)));
  return { scale, rot: rotate };
}

// Going out's "catch": a hand-emptying play's own cards bloom gold and lift,
// same 620ms every time — verbatim off the prototype's `catch` keyframe.
// Two segments (0-50%, 50-100%), each ease-out, rather than one duration
// straight through: the bloom and lift both peak at the midpoint and return,
// not ramp continuously to it.
const CATCH_MS = 620;
const CATCH_LIFT = -9;

function catchLift(catching: number, cardScale: number): number {
  "worklet";
  return catching * CATCH_LIFT * cardScale;
}

const CATCH_EASING = Easing.out(Easing.cubic);

/** A straight's cards are put down one after another, each pressed to the cloth as it touches. */
const PRESS = { by: 0.06, ms: 150 };

function pressAt(sinceMs: number): number {
  "worklet";
  return sinceMs <= 0 || sinceMs >= PRESS.ms ? 0 : PRESS.by * Math.sin((Math.PI * sinceMs) / PRESS.ms);
}

/** The shadow a card throws while it is off the cloth, in shares of its height at the top of a plain throw. */
const CAST = { x: 0.05, y: 0.16, grow: 0.06, opacity: 0.4 };
const CAST_BLUR = 12;
const CAST_COLOR = "rgba(0,0,0,0.8)";

// ─── PlayGroup ────────────────────────────────────────────────────────────────

/**
 * One play's cards, from the throw to the sweep: they fly on the play's own
 * clock, rest on the felt, are knocked aside by the play that beats them, go out under the one after it and are swept on these same views.
 */
function PlayGroup({ play, flight, role, leaving, beyond, sweep, sweepTop, hidden, drawn, dark, lit, signal, report, cardScale, roomW }: {
  play: TrickPlay;
  /** Its top card is lit. */
  lit: boolean;
  /** Non-null while the play is in the air; a group mounted without one never flies. */
  flight: Flight | null;
  role: PlayRole;
  /** Buried by a play that has yet to land: still seen until it does. */
  leaving: boolean;
  /** How far the play thrown over it reaches past its side, in points. */
  beyond: number;
  sweep: SweepMotion | null;
  sweepTop: boolean;
  /** Out of sight at rest; a play still moving is drawn regardless. */
  hidden: boolean;
  /** The whole pile's opacity: a pile faded out casts nothing on the felt. */
  drawn: SharedValue<boolean>;
  /** How dark the cloth is: written by a bomb on its way down. */
  dark: SharedValue<number>;
  signal: SharedValue<LandingSignal>;
  report: Report;
  cardScale: number;
  roomW: number;
}) {
  const cards = play.combo.cards;
  const [armed, setArmed] = useState(flight);
  // The same play thrown again (a replay scrubbing back) is a new throw on these views.
  if (flight !== null && flight !== armed) setArmed(flight);
  const spec = armed?.spec ?? play.spec;
  const clock = useFlightClock(signal, report.start, report.touch, report.end, armed === null);
  const flying = flight !== null;
  // Read live, not from the spec: a toggle mid-flight brings the cards to rest on the next frame (#786).
  const reduced = usePrefersReducedMotion();
  const still = reduced || spec.reduced;
  useEffect(() => {
    if (!armed) return;
    report.clock(armed.key, clock);
    clock.arm(armed.landing);
    clock.begin(armed.spec);
  }, [clock, armed, report]);
  const goingOut = armed?.landing.goingOut ?? false;
  const catching = useOwnedValue(0);
  const settled = useRef<Flight | null>(null);
  useEffect(() => {
    if (flying || !armed || settled.current === armed) return;
    settled.current = armed;
    // Only a flight that came to rest on its own frames catches; one withdrawn unseen lands in silence.
    if (goingOut && !still && clock.elapsed.get() >= armed.spec.end + LAND_WOBBLE_MS) {
      const half = CATCH_MS / 2;
      catching.set(withSequence(withTiming(1, { duration: half, easing: CATCH_EASING }), withTiming(0, { duration: half, easing: CATCH_EASING })));
    }
    clock.halt();
  }, [flying, armed, clock, goingOut, still, catching]);

  const wobble = useAnimatedStyle(() => {
    const w = wobbleAt(clock.elapsed.value, spec.end, still);
    return { transform: [{ scale: w.scale }, { rotate: `${w.rot}deg` }] };
  });

  const darkens = armed !== null && isBombTier(armed.force) && !still && !spec.catchUp;
  const { contact } = spec;
  useAnimatedReaction(
    () => (darkens ? bombDark(clock.elapsed.value, contact) : -1),
    (now, was) => {
      if (now >= 0 && now !== was) dark.set(now);
    }
  );
  useEffect(() => (darkens ? () => dark.set(0) : undefined), [darkens, dark]);

  const beaten = role === "beaten";
  const buried = role === "buried";
  const under = useOwnedValue(role === "top" ? 0 : 1);
  const knock = useOwnedValue(0);
  const gone = useOwnedValue(buried ? 1 : 0);
  const { key } = play;
  const beatenMs = motionMs("beaten", reduced);
  useLandingReaction(signal, (l) => {
    "worklet";
    if (l.key === key) return;
    const timing = { duration: beatenMs, easing: KNOCK_EASING, reduceMotion: ReduceMotion.Never };
    if (buried) gone.set(withTiming(1, timing));
    if (!beaten) return;
    under.set(withTiming(1, timing));
    const far = beatenMs > 0 ? knockOf(l.tier) : 0;
    if (far > 0) knock.set(withSequence(withTiming(far, timing), withTiming(far * KNOCK_REST, timing)));
  });
  // A rewind takes plays off the top with no landing: what they had covered lies as it did.
  const wasRole = useRef(role);
  useEffect(() => {
    const was = wasRole.current;
    wasRole.current = role;
    if (role === "top") {
      under.set(0);
      knock.set(0);
    }
    if (role !== "buried" && was === "buried") gone.set(0);
  }, [role, under, knock, gone]);
  const { slots, w, h } = fieldSlots(cards.length, play.dir, cardScale, roomW);
  const n = cards.length;
  const group = useMemo(() => ({ sweep, under, knock, gone, drawn, card: { w, h, n, beyond } }), [sweep, under, knock, gone, drawn, w, h, n, beyond]);
  // One worklet for the whole pose: React Native replaces a style's `transform` wholesale.
  const pose = useAnimatedStyle(() => {
    const { tx, ty, scale, rot, opacity } = groupPose(group);
    return { opacity, transform: [{ translateX: tx }, { translateY: ty }, { rotate: `${rot}deg` }, { scale }] };
  });

  const straight = play.combo.type === "straight" || play.combo.type === "royal_straight";
  const testID = sweep ? (sweepTop ? "sweep-cards" : undefined) : beaten ? "pile-prev-layer" : buried ? "pile-buried-layer" : undefined;
  const zIndex = pileGroupZ(flying, sweep !== null, role);
  const out = !flying && ((buried && !leaving) || (hidden && !sweep));
  return (
    <Animated.View
      testID={testID}
      pointerEvents="none"
      style={[pileStyles.group, { zIndex }, out && pileStyles.buried, pose]}
      {...a11yHidden(flying || sweep !== null)}
    >
      <Animated.View testID={flying ? "flying-cards" : undefined} pointerEvents="none" style={[StyleSheet.absoluteFill, wobble]}>
        {cards.map((card, i) => {
          const box = { position: "absolute" as const, left: slots[i].x - w / 2, top: slots[i].y - h / 2, width: w, height: h };
          return (
            <Fragment key={card.id}>
              {flying && <View testID="flight-slot" pointerEvents="none" style={box} />}
              <PlayCard card={card} i={i} spec={spec} still={still} elapsed={clock.elapsed} box={box} flying={flying} catching={goingOut ? catching : null} cardScale={cardScale} group={group} out={out} covered={role !== "top"} pressed={straight} lit={lit && i === cards.length - 1} />
            </Fragment>
          );
        })}
      </Animated.View>
    </Animated.View>
  );
}

function PlayCard({ card, i, spec, still, elapsed, box, flying, catching, cardScale, group, out, covered, pressed, lit }: {
  card: Card;
  lit: boolean;
  /** A play lies, or is about to lie, over its own. */
  covered: boolean;
  /** It is pressed down as it touches. */
  pressed: boolean;
  i: number;
  spec: FlightSpec;
  still: boolean;
  elapsed: SharedValue<number>;
  box: { position: "absolute"; left: number; top: number; width: number; height: number };
  flying: boolean;
  /** Null for a play that empties no hand: it never catches. */
  catching: SharedValue<number> | null;
  cardScale: number;
  group: GroupMotion;
  out: boolean;
}) {
  const from = spec.from[i];
  const to = spec.to[i];
  const landsAt = cardLandsMs(spec.contact, i, spec.n, spec.catchUp, spec.native);
  const table = useCardTable();
  const slotX = box.left + box.width / 2 - to.x;
  const slotY = box.top + box.height / 2 - to.y;
  const pile = table?.pile;
  const felt = table?.felt;
  const motion = table?.motion;
  useCardRect(
    table,
    `pile:${card.id}`,
    !out,
    [motion, catching, elapsed, group],
    () => {
      "worklet";
      if (!pile || !felt || !motion || out) return null;
      const g = groupPose(group);
      if (g.opacity <= 0 || !group.drawn.value) return null;
      const c = catching?.value ?? 0;
      const at = (t: number, held: boolean) => {
        const p = flightPose(t, i, spec.n, from, to, spec.catchUp, spec.native, spec.height);
        const drawn = pileCard(pile, g, wobbleAt(elapsed.value, spec.end, held), {
          slotX,
          slotY,
          x: p.x,
          y: p.y,
          rot: p.rot,
          scale: p.scale - (pressed ? pressAt(t - landsAt) : 0),
          liftY: catchLift(c, cardScale),
          w: box.width,
          h: box.height,
          lift: c,
          glow: c,
        });
        return designRect(drawn, felt, motion.value);
      };
      const rect = at(still ? AT_REST : elapsed.value, still);
      if (still || elapsed.value < spec.contact || elapsed.value >= spec.end + LAND_WOBBLE_MS) return rect;
      const { x, y, w, h, rot } = at(AT_REST, true);
      return { ...rect, shadow: { x, y, w, h, rot } };
    }
  );
  const style = useAnimatedStyle(() => {
    const t = still ? AT_REST : elapsed.value;
    const p = flightPose(t, i, spec.n, from, to, spec.catchUp, spec.native, spec.height);
    return {
      transform: [{ translateX: p.x - to.x }, { translateY: p.y - to.y }, { rotate: `${p.rot}deg` }, { scale: p.scale - (pressed ? pressAt(t - landsAt) : 0) }],
    };
  });
  const { width: w, height: h } = box;
  const cast = useAnimatedStyle(() => {
    const { arc } = flightAir(still ? AT_REST : elapsed.value, i, spec.catchUp, spec.native, spec.height);
    return {
      opacity: CAST.opacity * Math.min(1, arc),
      transform: [{ translateX: CAST.x * w * arc }, { translateY: CAST.y * h * arc }, { scale: 1 + CAST.grow * arc }],
    };
  });
  const shade = useAnimatedStyle(() => ({ opacity: group.under.value }));
  const radius = cardRadius(CARD_W(cardScale));
  // 0 at rest, 1 at the top of the lift — the table's own scale multiplies it
  // at render, so resizing the table cannot read as a fresh catch.
  const lift = useAnimatedStyle(() => ({ transform: [{ translateY: catchLift(catching?.value ?? 0, cardScale) }] }));
  const glow = useAnimatedStyle(() => ({ opacity: catching?.value ?? 0 }));
  return (
    <Animated.View testID={flying ? "flying-card" : undefined} nativeID={`card-pile:${card.id}`} style={[box, { zIndex: i }, style]}>
      {flying && <Animated.View testID="flight-shadow" pointerEvents="none" style={[pileStyles.cast, { borderRadius: radius, boxShadow: `0px 0px ${CAST_BLUR * cardScale}px ${CAST_COLOR}` }, cast]} />}
      <Animated.View style={lift}>
        {catching && <Animated.View pointerEvents="none" style={[pileStyles.catchGlow, { borderRadius: radius }, glow]} />}
        {lit && <View testID="pile-card-lit" pointerEvents="none" style={[pileStyles.litRing, { borderRadius: radius + RoundMoment.litRingPt }]} />}
        <View style={pileStyles.caughtCard}>
          <CardView testID="pile-card" card={card} scale={cardScale} />
        </View>
        {covered && <Animated.View testID="beaten-shade" pointerEvents="none" style={[pileStyles.shade, { borderRadius: radius }, shade]} />}
      </Animated.View>
    </Animated.View>
  );
}

// ─── PileLayer ────────────────────────────────────────────────────────────────

export interface PileLayerProps {
  trick: Trick;
  /** The plays in the air, each until its flight reports its end. */
  flights: readonly Flight[];
  signal: SharedValue<LandingSignal>;
  onFlightStart?: (key: string, landsAt: number, endsAt: number) => void;
  onFlightContact?: (key: string) => void;
  onFlightEnd: (key: string) => void;
  /** Each flight's clock, once, for whatever else must move on it. */
  onFlightClock?: (key: string, clock: FlightClock) => void;
  /** The sweep's fade has ended: the swept trick leaves the felt. */
  onSweepEnd: () => void;
  trickWinner: string | null;
  /** The width share the field's arc may take — see FIELD_WIDTH_SHARE. */
  roomW: number;
  /** The table's own scale — the pile draws its cards at `scale * FIELD_SCALE`. */
  scale?: number;
  /** Out of the layout while something else holds the centre: plays at rest hide, and a play still moving keeps moving. */
  hidden?: boolean;
  /** The whole pile's, for its fade before the next round. */
  opacity?: SharedValue<number>;
  /** The viewer won the trick: the top play's top card is lit. */
  lit?: boolean;
  /** How dark a bomb on its way down makes the cloth. */
  dark?: SharedValue<number>;
}

/**
 * Every play of the trick and the swept trick, each one group of views from
 * the throw to the end of its sweep, with the winner tag.
 */
export const PileLayer = memo(function PileLayer(props: PileLayerProps) {
  const { trick, flights, signal, trickWinner, roomW, scale = 1, hidden = false, lit = false } = props;
  const cardScale = scale * FIELD_SCALE;
  const reduceMotion = usePrefersReducedMotion();
  const opaque = useSharedValue(1);
  const shown = props.opacity ?? opaque;
  const fadeStyle = useAnimatedStyle(() => ({ opacity: shown.value }));
  const drawn = useDerivedValue(() => shown.value > 0);
  const ownDark = useSharedValue(0);
  const dark = props.dark ?? ownDark;

  const on = useRef(props);
  useEffect(() => {
    on.current = props;
  });
  const [report] = useState<Report>(() => ({
    start: (k, at, end) => on.current.onFlightStart?.(k, at, end),
    touch: (k, at) => {
      traceOnset("moment", "landing");
      if (DIAGNOSTICS) diag({ k: "trigger", t: at, name: "flightContact" });
      on.current.onFlightContact?.(k);
    },
    end: (k) => on.current.onFlightEnd(k),
    clock: (k, c) => on.current.onFlightClock?.(k, c),
  }));
  const sweepEnd = useCallback(() => on.current.onSweepEnd(), []);

  const swept = trick.swept;
  const travel = useSharedValue(0);
  const fade = useSharedValue(0);
  const seated = useRef<Trick["swept"]>(null);
  useEffect(() => {
    if (!swept) return;
    // A motion preference changing mid-sweep finishes this sweep, never starts it over.
    if (seated.current !== swept) {
      seated.current = swept;
      travel.value = 0;
      fade.value = 0;
    }
    const travelMs = motionMs("travel", reduceMotion);
    const solidMs = travelMs * SWEEP_SOLID;
    if (!reduceMotion) {
      travel.value = withTiming(1, { duration: travelMs, easing: SWEEP_EASING, reduceMotion: ReduceMotion.Never });
    }
    fade.value = withSequence(
      ReduceMotion.Never,
      withTiming(0, { duration: solidMs }),
      withTiming(1, { duration: travelMs - solidMs, easing: Easing.linear }, (finished) => {
        if (finished) scheduleOnRN(sweepEnd);
      })
    );
    return () => {
      cancelAnimation(travel);
      cancelAnimation(fade);
    };
  }, [swept, reduceMotion, travel, fade, sweepEnd]);
  const sweep = useMemo(() => (swept ? { travel, fade, to: swept.to } : null), [swept, travel, fade]);

  // One list, so a play keeps its views as it moves from the felt to the sweep.
  const sweeping = swept?.plays ?? [];
  const held = new Set([...sweeping, ...trick.plays].map((p) => p.key));
  const reach = (play: TrickPlay | undefined) => (play ? fieldSlots(play.combo.cards.length, play.dir, cardScale, roomW).boxW / 2 : 0);
  const beyondOf = (plays: readonly TrickPlay[], i: number) => Math.max(0, reach(plays[i + 1]) - reach(plays[i]));
  const groups = [
    ...sweeping.map((play, i) => ({ play, role: roleOf(sweeping, i), leaving: false, beyond: beyondOf(sweeping, i), sweep, sweepTop: i === sweeping.length - 1 })),
    ...trick.plays.map((play, i) => ({ play, role: roleOf(trick.plays, i), leaving: flights.length > 0 && i === trick.plays.length - 3, beyond: beyondOf(trick.plays, i), sweep: null, sweepTop: false })),
    ...flights.filter((f) => !held.has(f.key)).map((play) => ({ play, role: "top" as const, leaving: false, beyond: 0, sweep: null, sweepTop: false })),
  ];
  const flightOf = new Map(flights.map((f) => [f.key, f]));

  const top = topPlay(trick.plays);
  const stack = top ? fieldSlots(top.combo.cards.length, top.dir, cardScale, roomW) : null;

  // A plain view with no z-index of its own, so each group's `zIndex` reaches the moments beside it.
  return (
    <Animated.View style={[pileStyles.pileArea, hidden && pileStyles.aside, fadeStyle]} testID="pile-area">
      {trickWinner && !hidden ? (
        <Animated.View
          exiting={FadeOut.duration(noticeTiming("chip", reduceMotion).exit).reduceMotion(ReduceMotion.Never)}
          style={[pileStyles.winnerAt, { marginTop: pileNoteBelowPile(scale) }]}
        >
          <TrickWinnerMark name={trickWinner} scale={scale} />
        </Animated.View>
      ) : null}

      <View style={[pileStyles.pileStack, { width: stack?.boxW ?? 0, height: stack?.h ?? 0 }]}>
        {groups.map(({ play, role, leaving, beyond, sweep: motion, sweepTop }) => (
          <PlayGroup
            key={play.key}
            play={play}
            flight={flightOf.get(play.key) ?? null}
            role={role}
            leaving={leaving}
            beyond={beyond}
            sweep={motion}
            sweepTop={sweepTop}
            hidden={hidden}
            lit={lit && motion === null && play.key === top?.key}
            drawn={drawn}
            dark={dark}
            signal={signal}
            report={report}
            cardScale={cardScale}
            roomW={roomW}
          />
        ))}
      </View>
    </Animated.View>
  );
});

// ─── usePileFlight ────────────────────────────────────────────────────────────

// How long the trick-winner tag stays over the pile. A domain beat, not a
// generic UI transition, so it is not a Motion token.
export const TRICK_WINNER_MS = 1800;

export interface PileFlightInput {
  layout: TableLayout;
  seating: Seating;
  lastPlayedCombination: Combination | null;
  lastPlayedBy: number;
  lastMove: LastMove;
  /** GameTable's `scrubbed`. */
  scrubbed?: boolean;
  roundOver: boolean;
  /**
   * Online, `matchOver` arrives on its own socket packet after `roundOver` — a
   * second render the dedupe below skips, so a flight still in the air is
   * re-armed with the tier it now closes on. `viewerWon` the same: online, a
   * teams round's outcome waits for `game:round_over`'s scores, and a win scored
   * after the contact never shakes, the shake being the contact's.
   */
  matchOver: boolean;
  viewerWon: boolean;
  /** The table's one timeline: a throw's landing sound waits there for the flight's reported contact. */
  timeline: Pick<TableTimeline, "awaitFlight" | "moment" | "flightStarted" | "drop" | "inFlight" | "landsAt">;
  playTrickStart: () => void;
  /** The viewer's hand cards as last drawn (`StraightHand`'s `onOrigins`), from the hand zone's centre. */
  handOrigins: { readonly current: ReadonlyMap<string, CardFrom> };
  handPoses: HandPoses;
  /** The width share the field's cards may take — see FIELD_WIDTH_SHARE. */
  roomW: number;
  /** A reconnect is replaying the table, so the throw is the mockup's shorter catch-up. */
  catchUp: boolean;
  /** GameTable's `onPlayOutThrow` is present: the bots are playing the round out. */
  playingOut?: boolean;
  /** Read at mount only: the play the table mounts on was thrown before a save, so it rests on the pile. */
  restored: boolean;
}

/**
 * The flying card, the pile under it and the trick-winner tag over it, derived
 * straight from the game state so a card can never be shown twice or dropped.
 * CLAUDE.md marks this load-bearing.
 *
 * `ending.landedAt` is the landing of the play that ended the round, or when `roundOver` was first
 * seen if nothing flew for it; `ending` is null while the round runs or that play flies.
 */
export function usePileFlight({
  lastPlayedCombination,
  lastPlayedBy,
  lastMove,
  scrubbed = false,
  roundOver,
  matchOver,
  viewerWon,
  layout,
  seating,
  timeline,
  playTrickStart,
  handOrigins,
  handPoses,
  roomW,
  catchUp,
  playingOut = false,
  restored,
}: PileFlightInput) {
  const reduceMotion = usePrefersReducedMotion();
  const { awaitFlight, moment, flightStarted, drop, inFlight, landsAt } = timeline;
  useTraceSource("flight", readFlightFromDom);

  // The tag over the pile, raised by every closing pass seen; the pass leaves `lastPlayedBy` naming
  // the trick's winner. The seat is what is stored, not the name — the name is looked up at render,
  // so a game update that only changes the player list cannot restart the banner's own timers.
  // The won cards are held under it unless a replay reached the pass by a rewind or a jump, which
  // leaves some other play on the felt. While bots play the round out the lead takes the tag down with
  // them: at that pace it would outlast the next trick's plays.
  const [watch, setWatch] = useState<{
    seen: LastMove | null;
    holds: boolean;
    tag: { seat: number; closure: number } | null;
  }>({ seen: null, holds: false, tag: null });
  const fresh = moveSince(watch.seen, lastMove);
  if (fresh) {
    const closes = fresh.kind === "pass" && fresh.closedTrick;
    setWatch({
      seen: lastMove,
      holds: closes && !scrubbed,
      tag: closes ? { seat: lastPlayedBy, closure: fresh.seq } : playingOut && fresh.kind === "play" ? null : watch.tag,
    });
  }
  const trickWinnerTag = watch.tag;
  const trickClosedBy = watch.holds ? lastPlayedBy : null;
  const [trick, setTrick] = useState<Trick>(NO_TRICK);
  const [flights, setFlights] = useState<Flight[]>([]);
  const [endedAt, setEndedAt] = useState<number | null>(null);
  const flightsRef = useRef(flights);
  useEffect(() => {
    flightsRef.current = flights;
  });
  const touched = useRef(new Set<string>());
  const started = useRef(new Set<string>());
  // Non-null while the winning combination is being held on the felt under the
  // trick-winner tag. Its presence is what tells the pile effect the felt is
  // spoken for.
  const trickHoldRef = useRef<{ timer: ReturnType<typeof setTimeout>; collect: () => void } | null>(
    null
  );
  const prevComboKeyRef = useRef<string>("");
  const beatsRef = useRef<Combination | null>(null);
  const atRestRef = useRef(restored);
  const closureRef = useRef({ matchOver, viewerWon });
  const clocks = useRef(new Map<string, FlightClock>());
  useEffect(() => {
    closureRef.current = { matchOver, viewerWon };
    for (const f of flightsRef.current) {
      if (touched.current.has(f.key)) continue;
      clocks.current.get(f.key)?.arm({
        ...f.landing,
        tier: landingTier({ force: f.force, roundOver: f.roundOver, matchOver, viewerWon }),
        pulses: landingPulsesFor({
          cards: f.landing.cards,
          bomb: f.landing.heavy,
          mine: f.landing.mine,
          goingOut: f.landing.goingOut,
          closesRound: f.roundOver,
          closesMatch: f.roundOver && matchOver,
        }),
      });
    }
  }, [matchOver, viewerWon]);

  useEffect(
    () => () => {
      if (trickHoldRef.current) clearTimeout(trickHoldRef.current.timer);
    },
    []
  );

  // An effect, never render: the commit that ends the round has not yet taken its throw, so a
  // render would see the ending before the flight it waits for.
  const endedSeen = useRef(false);
  useEffect(() => {
    if (endedSeen.current === roundOver) return;
    endedSeen.current = roundOver;
    setEndedAt(roundOver ? performance.now() : null);
  }, [roundOver]);

  // The dedupe on `prevComboKeyRef` comes before anything with an effect, so a
  // re-run for one of the other dependencies leaves the pile, the flying card
  // and the pending impact exactly as they were.
  useEffect(() => {
    // Clearing the felt and announcing a new trick are one beat, whether it
    // happens now or after the winning cards have been held.
    const openNewTrick = () => {
      playTrickStart();
      setTrick(clearTrick);
    };

    const combo = lastPlayedCombination;
    const atRest = atRestRef.current;
    atRestRef.current = false;
    if (combo === null) {
      // The winning cards are being held for the tag; nothing may take the
      // felt out from under them until the hold expires or a new lead arrives.
      if (trickHoldRef.current) return;
      if (prevComboKeyRef.current === "") {
        setTrick(clearTrick);
        return;
      }
      prevComboKeyRef.current = "";
      beatsRef.current = null;
      if (trickClosedBy !== null) {
        const dir = seatDirection(trickClosedBy, seating.viewerSeat, seating.players.length);
        const hand = dir === "bottom" ? null : fanCard(dir, trickClosedBy, layout, seating);
        const origin = hand ? { dx: hand.x, dy: hand.y } : layout.seatPoint(dir);
        const collect = () => {
          trickHoldRef.current = null;
          setTrick((t) => sweepTrick(t, origin));
          openNewTrick();
        };
        trickHoldRef.current = { timer: setTimeout(collect, TRICK_WINNER_MS), collect };
        return;
      }
      openNewTrick();
      return;
    }
    const key = comboKey(combo, lastPlayedBy);
    if (key === prevComboKeyRef.current) return;
    // A lead inside the hold window ends it early: the new card has to fly
    // onto a cleared pile while the won cards sweep away underneath it.
    if (trickHoldRef.current) {
      clearTimeout(trickHoldRef.current.timer);
      trickHoldRef.current.collect();
    }
    prevComboKeyRef.current = key;

    const thrown = readThrownPlay({ combo, playedBy: lastPlayedBy }, layout, seating, handOrigins.current, handPoses);
    const force = playForce(combo.type, beatsRef.current?.type === "bomb");
    beatsRef.current = combo;
    const { slots, boxW } = fieldSlots(thrown.cards.length, thrown.dir, layout.scale * FIELD_SCALE, roomW);
    const spec = flightSpec(key, thrown.from, slots, catchUp || (playingOut && thrown.dir !== "bottom"), reduceMotion, Platform.OS !== "web", throwHeight(force));
    const play: TrickPlay = { key, combo, playedBy: lastPlayedBy, dir: thrown.dir, spec };
    if (atRest) {
      setTrick((t) => playOnto(t, play));
      return;
    }

    // The owner's ruling: throws queued while nothing was drawn land at once and in silence, all but the newest.
    const unseen = new Set(flightsRef.current.filter((f) => f.hidden && !started.current.has(f.key)).map((f) => f.key));
    unseen.forEach(drop);
    awaitFlight(key);
    const landed = {
      cards: thrown.cards.length,
      bomb: thrown.heavy,
      mine: thrown.dir === "bottom",
      goingOut: thrown.emptiedHand,
      closesRound: roundOver,
    };
    moment({ kind: "landing", ...landed });

    const landing: LandingPayload = {
      tier: landingTier({ force, roundOver: roundOver, ...closureRef.current }),
      cards: thrown.cards.length,
      span: boxW,
      x: thrown.pile.x,
      y: thrown.pile.y,
      goingOut: thrown.emptiedHand,
      heavy: thrown.heavy,
      mine: thrown.dir === "bottom",
      catchUp,
      pulses: landingPulsesFor({ ...landed, closesMatch: roundOver && closureRef.current.matchOver }),
    };
    setTrick((t) => playOnto(t, play));
    unseen.forEach((k) => clocks.current.delete(k));
    touched.current.delete(key);
    started.current.delete(key);
    setFlights((f) => [...f.filter((x) => !unseen.has(x.key) && x.key !== key), { ...play, force, landing, roundOver: roundOver, hidden: inBackground() }]);
  }, [
    lastPlayedCombination,
    lastPlayedBy,
    trickClosedBy,
    roundOver,
    reduceMotion,
    playTrickStart,
    layout,
    seating,
    handOrigins,
    handPoses,
    roomW,
    catchUp,
    playingOut,
    awaitFlight,
    moment,
    drop,
  ]);

  // A trick closes on a pass, never on a play, so the trick-win sting is that
  // closing pass's own event (useTableFeedback) and this tag is only the banner —
  // the trick-start sting is deferred for as long as it is up.
  useEffect(() => {
    if (trickWinnerTag === null) return;
    const dismiss = setTimeout(() => setWatch((w) => ({ ...w, tag: null })), TRICK_WINNER_MS);
    return () => clearTimeout(dismiss);
  }, [trickWinnerTag]);

  const onFlightContact = useCallback(
    (key: string) => {
      touched.current.add(key);
    },
    []
  );
  const onFlightStart = useCallback(
    (key: string, landsAt: number, endsAt: number) => {
      started.current.add(key);
      flightStarted(key, landsAt, endsAt);
    },
    [flightStarted]
  );
  const onFlightDone = useCallback((key: string) => {
    touched.current.delete(key);
    started.current.delete(key);
    clocks.current.delete(key);
    setFlights((f) => f.filter((x) => x.key !== key));
  }, []);
  const onFlightClock = useCallback((key: string, clock: FlightClock) => {
    clocks.current.set(key, clock);
  }, []);

  const endSweep = useCallback(() => setTrick(sweepEnded), []);
  const landedAt = endedAt === null || inFlight ? null : Math.max(landsAt ?? 0, endedAt);
  const ending = useMemo(() => (landedAt === null ? null : { landedAt }), [landedAt]);

  return {
    ending,
    trick,
    endSweep,
    flights,
    trickWinnerTag,
    onFlightStart,
    onFlightContact,
    onFlightDone,
    onFlightClock,
  };
}

// ─── Styles ───────────────────────────────────────────────────────────────────

const pileStyles = StyleSheet.create({
  // A point at the pile's centre, so a group turns, wobbles and sweeps about it.
  group: { position: "absolute", left: "50%", top: "50%", width: 0, height: 0 },
  buried: { display: "none" },
  // Out of the flow while something else holds the centre, still centred for whatever is moving.
  aside: { position: "absolute" },
  pileArea: {
    alignItems: "center",
    justifyContent: "center",
    minHeight: PILE_MIN_H,
  },
  // Behind a catching card, never on it: the iOS renderer paints siblings in
  // its own order (#209), and "behind" is the whole of this effect.
  catchGlow: {
    position: "absolute",
    top: 2, left: 2, right: 2, bottom: 2,
    zIndex: Layer.felt,
    backgroundColor: CardGlow.color,
    ...Shadow.cardGlow,
  },
  // Behind the card for the same reason: only the ring's edge shows around it.
  litRing: {
    position: "absolute",
    top: -RoundMoment.litRingPt, left: -RoundMoment.litRingPt, right: -RoundMoment.litRingPt, bottom: -RoundMoment.litRingPt,
    zIndex: Layer.felt,
    backgroundColor: Colors.accentText,
    ...Shadow.litCard,
  },
  caughtCard: { zIndex: Layer.table },
  shade: { ...StyleSheet.absoluteFill, zIndex: Layer.table + 1, backgroundColor: BEATEN_SHADE },
  cast: { ...StyleSheet.absoluteFill, zIndex: Layer.felt, backgroundColor: CAST_COLOR },
  winnerAt: { position: "absolute", top: "50%", height: 0, justifyContent: "center", zIndex: Layer.rail },
  pileStack: {
    alignItems: "center",
    justifyContent: "center",
    position: "relative",
  },
});
