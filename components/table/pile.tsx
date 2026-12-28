import { Fragment, memo, startTransition, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { Platform, View, StyleSheet, type StyleProp, type ViewProps, type ViewStyle } from "react-native";
import Animated, {
  useAnimatedReaction,
  useAnimatedStyle,
  useDerivedValue,
  useSharedValue,
  withTiming,
  withSequence,
  Easing,
  cancelAnimation,
  ReduceMotion,
  type SharedValue,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { CardView } from "@/components/CardView";
import { CardGlow, Colors, RoundMoment, motionMs, Shadow, Layer } from "@/lib/theme";
import { usePrefersReducedMotion } from "@/lib/accessibility";
import { inPixels, inSteps, lightInSteps, useOwnedValue } from "@/lib/motion";
import { webDeps } from "@/lib/platform";
import { traceOnset, useTraceSource } from "@/lib/e2eTrace";
import { DIAGNOSTICS, diag } from "@/lib/diagnostics";
import { readFlightFromDom } from "./flightTrace";
import type { Card, Combination, LastMove } from "@/lib/game/gameEngine";
import type { Laid } from "@/lib/game/replay";
import { CARD_W, CARD_H, cardRadius } from "@/components/cardFaceModel";
import { seatDirection, type FlyDirection } from "@/components/seatLayout";
import { isHighPlay, playGrade } from "@/lib/playGrade";
import { knockOf, landingTier, LAND_WOBBLE_MS, landWobble, playForce, throwHeight, type PlayForce } from "@/components/impact";
import { comboKey } from "@/components/passes";
import { moveSince } from "@/lib/game/moves";
import { fanCard, readThrownPlay } from "@/components/table/throws";
import { PILE_MIN_H, pileScale, type Seating, type TableLayout } from "@/components/tableLayout";
import { clearTrick, layTrick, NO_TRICK, playOnto, roleOf, SWEEP_MS, sweepEnded, sweepPose, sweepTrick, topPlay, TRICK_BEAT_MS, type PlayRole, type Trick, type TrickPlay, type TakenBy } from "./trick";
import { beatenPose, cardLandsMs, flightAir, fieldSlots, flightPose, reachesPast, throwStaggerMs, type CardFrom } from "@/components/flightPose";
import { a11yHidden } from "@/lib/a11y";
import { landingPulsesFor } from "@/lib/device/moments";
import { OVER, showMs, SHOWS } from "./playShow";
import { fallsOn, stopsFalling, type Falling } from "./showClock";
import { NO_LANDING, AT_REST, flightSpec, inBackground, useFlightClock, type FlightClock, type FlightSpec, type LandingPayload, type LandingSignal } from "./useFlightClock";
import { useLandingReaction } from "./useLandingReaction";
import { useAir, type TableTimeline } from "./tableTimeline";
import { designRect, pileCard, type GroupPose, type WobblePose } from "./cardRects";
import { useCardRect, useCardTable, type HandPoses } from "./useCardRects";
import { pileGroupZ } from "./pileOrder";
import { evenly } from "@/lib/evenly";

/** A play's place on the felt of a table at `scale`, and what its cards are drawn at. Mid-throw and the frame after it lands are one call, so a play cannot shift as it arrives. */
function placeOf(n: number, dir: FlyDirection, scale: number, roomW: number) {
  const drawnAt = scale * pileScale(n);
  const w = CARD_W(drawnAt);
  const h = CARD_H(drawnAt);
  return { ...fieldSlots(n, dir, w, h, roomW), w, h, drawnAt };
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

/** `at`: ms into the sweep. Where motion is reduced only `fade` runs. */
interface SweepMotion {
  at: SharedValue<number>;
  fade: SharedValue<number>;
  to: { dx: number; dy: number };
}

/** How much of a hard landing's knock a beaten play keeps once it has come to rest. */
const KNOCK_REST = 0.5;
/** How far a high card is knocked by whatever beats it. */
const HIGH_KNOCK = 0.55;
const KNOCK_EASING = Easing.out(Easing.cubic);
const BEATEN_SHADE = "rgba(0,0,0,0.24)";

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

const NO_WAY = { dx: 0, dy: 0 };

function groupPose(g: GroupMotion): GroupPose & { opacity: number } {
  "worklet";
  const s = sweepPose(g.sweep?.at.value ?? 0, g.sweep?.to ?? NO_WAY);
  const spread = 1 - s.closed;
  const { w, beyond } = g.card;
  const beaten = beatenPose(inPixels(g.under.value * spread, beyond + w / 2), inPixels(g.knock.value * spread, w), g.card);
  return {
    tx: s.x + beaten.x,
    ty: s.y + beaten.y,
    scale: s.scale,
    drop: 0,
    rot: s.rot + beaten.rot,
    opacity: s.opacity * (1 - (g.sweep?.fade.value ?? 0)) * (1 - lightInSteps(g.gone.value)),
  };
}

/** How far a card has closed to the middle of its play, on the way to the stack. */
function closedOf(g: GroupMotion): number {
  "worklet";
  return g.sweep ? sweepPose(g.sweep.at.value, g.sweep.to).closed : 0;
}

function wobbleAt(elapsed: number, end: number, still: boolean): WobblePose {
  "worklet";
  const { scale, rotate } = landWobble(still ? 0 : Math.min(1, Math.max(0, (elapsed - end) / LAND_WOBBLE_MS)));
  // Each a fifth of a point at the play's edge: its end dies away for longer than it is seen to.
  return { scale: 1 + inSteps(scale - 1, 500), rot: inSteps(rotate, 10) };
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
const CAST = { x: 0.05, y: 0.16, grow: 0.06, opacity: 0.28 };
const CAST_BLUR = 16;
const CAST_COLOR = "rgba(0,0,0,0.8)";

// ─── PlayGroup ────────────────────────────────────────────────────────────────

/**
 * One play's cards, from the throw to the sweep: they fly on the play's own
 * clock, rest on the felt, are knocked aside by the play that beats them, go out under the one after it and are swept on these same views.
 */
function PlayGroup({ play, flight, role, leaving, beyond, sweep, sweepTop, hidden, drawn, falling, lit, signal, report, scale, roomW }: {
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
  /** Written by a play whose light begins before it lands. */
  falling: SharedValue<Falling | null>;
  signal: SharedValue<LandingSignal>;
  report: Report;
  scale: number;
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
    return { transform: [...evenly(w.scale), { rotate: `${w.rot}deg` }] };
  });

  const force = armed?.force ?? "single";
  const height = armed?.landing.grade.height ?? 0;
  const by = play.dir;
  const leads = armed !== null && SHOWS[force][height].leadMs > 0 && !still && !spec.catchUp;
  const { contact } = spec;
  const { x, y, span } = armed?.landing ?? NO_LANDING;
  const setsOut = leads && SHOWS[force][height].rolls ? cardLandsMs(contact, 0, spec.n, spec.catchUp, spec.native) : 0;
  useAnimatedReaction(
    () => {
      const t = clock.elapsed.value;
      if (!leads || t <= setsOut || (t >= contact && t !== AT_REST)) return null;
      return t === AT_REST ? OVER : showMs(SHOWS[force][height], t, contact, setsOut);
    },
    (ms, was) => {
      if (ms !== null && ms !== was) fallsOn(falling, { key: spec.key, rollMs: setsOut > 0 ? contact - setsOut : 0, force, height, by, lies: { x, y, span }, ms });
    },
    webDeps([clock, leads, force, height, by, x, y, span, contact, setsOut, spec, falling])
  );
  const { key: thrownAs } = spec;
  useEffect(() => (leads ? () => stopsFalling(falling, thrownAs) : undefined), [leads, falling, thrownAs]);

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
    const far = beatenMs > 0 ? Math.max(knockOf(l.tier, l.grade.height), l.struck >= 0 ? HIGH_KNOCK : 0) : 0;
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
  const { slots, w, h, drawnAt: cardScale } = placeOf(cards.length, play.dir, scale, roomW);
  const n = cards.length;
  const group = useMemo(() => ({ sweep, under, knock, gone, drawn, card: { w, h, n, beyond } }), [sweep, under, knock, gone, drawn, w, h, n, beyond]);
  // One worklet for the whole pose: React Native replaces a style's `transform` wholesale.
  const pose = useAnimatedStyle(() => {
    const { tx, ty, scale, rot, opacity } = groupPose(group);
    return { opacity, transform: [{ translateX: tx }, { translateY: ty }, { rotate: `${rot}deg` }, ...evenly(scale)] };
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
  const landsAt = cardLandsMs(spec.contact, i, spec.n, spec.catchUp, spec.native, spec.height);
  const table = useCardTable();
  const slotX = box.left + box.width / 2 - to.x;
  const slotY = box.top + box.height / 2 - to.y;
  const pile = table?.pile;
  const felt = table?.felt;
  const motion = table?.motion;
  const homeX = box.left + box.width / 2;
  const homeY = box.top + box.height / 2;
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
      const closed = closedOf(group);
      const at = (t: number, held: boolean) => {
        const p = flightPose(t, i, spec.n, from, to, spec.catchUp, spec.native, spec.height);
        const drawn = pileCard(pile, g, wobbleAt(elapsed.value, spec.end, held), {
          slotX,
          slotY,
          x: p.x - homeX * closed,
          y: p.y - homeY * closed,
          rot: p.rot * (1 - closed),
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
    const closed = closedOf(group);
    return {
      transform: [{ translateX: p.x - to.x - homeX * closed }, { translateY: p.y - to.y - homeY * closed }, { rotate: `${p.rot * (1 - closed)}deg` }, ...evenly(p.scale - (pressed ? pressAt(t - landsAt) : 0))],
    };
  });
  const { width: w, height: h } = box;
  const cast = useAnimatedStyle(() => {
    const { arc } = flightAir(still ? AT_REST : elapsed.value, i, spec.catchUp, spec.native, spec.height);
    return {
      opacity: CAST.opacity * Math.min(1, arc),
      transform: [{ translateX: CAST.x * w * arc }, { translateY: CAST.y * h * arc }, ...evenly(1 + CAST.grow * arc)],
    };
  });
  const shade = useAnimatedStyle(() => ({ opacity: lightInSteps(group.under.value) }));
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
  /** The width share the field's arc may take — see FIELD_WIDTH_SHARE. */
  roomW: number;
  /** The table's own scale — the pile draws its cards at `pileScale` of it. */
  scale?: number;
  /** Out of the layout while something else holds the centre: plays at rest hide, and a play still moving keeps moving. */
  hidden?: boolean;
  /** The whole pile's, for its fade before the next round. */
  opacity?: SharedValue<number>;
  /** The viewer won the trick: the top play's top card is lit. */
  lit?: boolean;
  /** The play on its way down whose light has begun (showClock.ts). */
  falling?: SharedValue<Falling | null>;
}

/**
 * Every play of the trick and the swept trick, each one group of views from
 * the throw to the end of its sweep.
 */
export const PileLayer = memo(function PileLayer(props: PileLayerProps) {
  const { trick, flights, signal, roomW, scale = 1, hidden = false, lit = false } = props;
  const reduceMotion = usePrefersReducedMotion();
  const opaque = useSharedValue(1);
  const shown = props.opacity ?? opaque;
  const fadeStyle = useAnimatedStyle(() => ({ opacity: shown.value }));
  const drawn = useDerivedValue(() => shown.value > 0);
  const ownFalling = useSharedValue<Falling | null>(null);
  const falling = props.falling ?? ownFalling;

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
  const sweptMs = useSharedValue(0);
  const fade = useSharedValue(0);
  const seated = useRef<Trick["swept"]>(null);
  useEffect(() => {
    if (!swept) return;
    // A motion preference changing mid-sweep finishes this sweep, never starts it over.
    if (seated.current !== swept) {
      seated.current = swept;
      sweptMs.value = 0;
      fade.value = 0;
    }
    const [run, to, duration] = reduceMotion ? [fade, 1, motionMs("travel", true)] : [sweptMs, SWEEP_MS, SWEEP_MS];
    run.value = withTiming(to, { duration, easing: Easing.linear, reduceMotion: ReduceMotion.Never }, (finished) => {
      if (finished) scheduleOnRN(sweepEnd);
    });
    return () => {
      cancelAnimation(sweptMs);
      cancelAnimation(fade);
    };
  }, [swept, reduceMotion, sweptMs, fade, sweepEnd]);
  const sweep = useMemo(() => (swept ? { at: sweptMs, fade, to: swept.to } : null), [swept, sweptMs, fade]);

  // One list, so a play keeps its views as it moves from the felt to the sweep.
  const sweeping = swept?.plays ?? [];
  const held = new Set([...sweeping, ...trick.plays].map((p) => p.key));
  const placed = (play: TrickPlay) => placeOf(play.combo.cards.length, play.dir, scale, roomW);
  const beyondOf = (plays: readonly TrickPlay[], i: number) => (i + 1 < plays.length ? reachesPast(placed(plays[i + 1]), placed(plays[i])) : 0);
  const groups = [
    ...sweeping.map((play, i) => ({ play, role: roleOf(sweeping, i), leaving: false, beyond: beyondOf(sweeping, i), sweep, sweepTop: i === sweeping.length - 1 })),
    ...trick.plays.map((play, i) => ({ play, role: roleOf(trick.plays, i), leaving: flights.length > 0 && i === trick.plays.length - 3, beyond: beyondOf(trick.plays, i), sweep: null, sweepTop: false })),
    ...flights.filter((f) => !held.has(f.key)).map((play) => ({ play, role: "top" as const, leaving: false, beyond: 0, sweep: null, sweepTop: false })),
  ];
  const flightOf = new Map(flights.map((f) => [f.key, f]));

  const top = topPlay(trick.plays);
  const stack = top ? placed(top) : null;

  // A plain view with no z-index of its own, so each group's `zIndex` reaches the moments beside it.
  return (
    <Animated.View style={[pileStyles.pileArea, hidden && pileStyles.aside, fadeStyle]} testID="pile-area">
      <View style={[pileStyles.pileStack, { width: 2 * (stack?.reach ?? 0), height: stack?.h ?? 0 }]}>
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
            falling={falling}
            signal={signal}
            report={report}
            scale={scale}
            roomW={roomW}
          />
        ))}
      </View>
    </Animated.View>
  );
});

// ─── The pile's own state ─────────────────────────────────────────────────────

interface PileState {
  trick: Trick;
  /** The plays in the air, each until its flight reports its end. */
  flights: readonly Flight[];
}

/** Read by the pile alone, so that a throw is drawn without the table round it being drawn again. */
export interface PileStore {
  get: () => PileState;
  subscribe: (listener: () => void) => () => void;
}

function createPile() {
  let state: PileState = { trick: NO_TRICK, flights: [] };
  const listeners = new Set<() => void>();
  return {
    get: () => state,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    change: (next: Partial<PileState>) => {
      const was = state;
      state = { ...was, ...next };
      if (state.trick !== was.trick || state.flights !== was.flights) listeners.forEach((told) => told());
    },
  };
}

const usePile = (pile: PileStore): PileState => useSyncExternalStore(pile.subscribe, pile.get, pile.get);

export function LivePile({ pile, ...props }: Omit<PileLayerProps, "trick" | "flights"> & { pile: PileStore }) {
  const { trick, flights } = usePile(pile);
  return <PileLayer {...props} trick={trick} flights={flights} />;
}

/** The band the pile lies in, `raised` while a play is in the air. */
export function PileBand({ pile, style, raised, ...view }: ViewProps & { pile: PileStore; raised: StyleProp<ViewStyle> }) {
  const inTheAir = usePile(pile).flights.length > 0;
  return <View {...view} style={[style, inTheAir && raised]} />;
}

// ─── usePileFlight ────────────────────────────────────────────────────────────

export interface PileFlightInput {
  layout: TableLayout;
  seating: Seating;
  lastPlayedCombination: Combination | null;
  lastPlayedBy: number;
  lastMove: LastMove;
  /** GameTable's `scrubbed` and `laid`. */
  scrubbed?: boolean;
  laid?: readonly Laid[];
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
  /** The seat first out, -1 before anyone is. */
  winner: number;
  /** The table's one timeline: a throw's landing sound waits there for the flight's reported contact. */
  timeline: Pick<TableTimeline, "awaitFlight" | "pending" | "moment" | "holdTurn" | "flightStarted" | "drop" | "air" | "subscribe">;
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
 * The flying card, the pile under it and the trick on its way to its winner, derived
 * straight from the game state so a card can never be shown twice or dropped.
 *
 * `ending.landedAt` is the landing of the play that ended the round, or when `roundOver` was first
 * seen if nothing flew for it; `ending` is null while the round runs or that play flies.
 */
export function usePileFlight({
  lastPlayedCombination,
  lastPlayedBy,
  lastMove,
  scrubbed = false,
  laid,
  roundOver,
  matchOver,
  viewerWon,
  winner,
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
  const { awaitFlight, pending, moment, holdTurn, flightStarted, drop } = timeline;
  useTraceSource("flight", readFlightFromDom);

  // A closing pass leaves `lastPlayedBy` naming the trick's winner. The won cards go to them unless a
  // replay reached the pass by a rewind or a jump, which leaves some other play on the felt.
  const [watch, setWatch] = useState<{ seen: LastMove | null; holds: boolean }>({ seen: null, holds: false });
  const fresh = moveSince(watch.seen, lastMove);
  if (fresh) setWatch({ seen: lastMove, holds: fresh.kind === "pass" && fresh.closedTrick && !scrubbed });
  // A signal, not state: the winner's name and figure answer it, and no other part of any seat renders for it.
  const taken = useSharedValue<TakenBy | null>(null);
  const takenAs = useRef<TakenBy | null>(null);
  const trickClosedBy = watch.holds ? lastPlayedBy : null;
  const [pile] = useState(createPile);
  /** The trick as the table's words and endings read it: after the pile, in slices. */
  const [trick, setSeen] = useState<Trick>(NO_TRICK);
  const setTrick = useCallback(
    (next: (was: Trick) => Trick) => {
      pile.change({ trick: next(pile.get().trick) });
      startTransition(() => setSeen(pile.get().trick));
    },
    [pile]
  );
  const [endedAt, setEndedAt] = useState<number | null>(null);
  const touched = useRef(new Set<string>());
  const started = useRef(new Set<string>());
  // Non-null while the winning combination is held on the felt for its beat. Its presence is what
  // tells the pile effect the felt is spoken for.
  const trickHoldRef = useRef<{ timer: ReturnType<typeof setTimeout>; collect: () => void } | null>(
    null
  );
  const prevComboKeyRef = useRef<string>("");
  const beatsRef = useRef<{ combo: Combination; by: number } | null>(null);
  const atRestRef = useRef(restored);
  const closureRef = useRef({ matchOver, viewerWon, winner });
  const clocks = useRef(new Map<string, FlightClock>());
  useLayoutEffect(() => {
    closureRef.current = { matchOver, viewerWon, winner };
    for (const f of pile.get().flights) {
      if (touched.current.has(f.key)) continue;
      clocks.current.get(f.key)?.arm({
        ...f.landing,
        tier: landingTier({ force: f.force, roundOver: f.roundOver, matchOver, viewerWon }),
        pulses: landingPulsesFor({
          cards: f.landing.cards,
          bomb: f.landing.heavy,
          mine: f.landing.mine,
          grade: f.landing.grade,
          goingOut: f.landing.goingOut,
          closesRound: f.roundOver,
          closesMatch: f.roundOver && matchOver,
        }),
      });
    }
  }, [matchOver, viewerWon, winner, pile]);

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
    const tell = () => setEndedAt(roundOver ? performance.now() : null);
    // Over a throw it may be drawn in slices: the ending waits for the landing anyway.
    if (pending()) startTransition(tell);
    else tell();
  }, [roundOver, pending]);

  // The dedupe on `prevComboKeyRef` comes before anything with an effect, so a
  // re-run for one of the other dependencies leaves the pile, the flying card
  // and the pending impact exactly as they were.
  //
  // A layout effect: the commit it follows has taken the cards out of the hand, and they must be
  // on the pile's own views before that is painted.
  useLayoutEffect(() => {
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
      // Nothing may take the felt out from under the winning cards until their beat ends or a new lead arrives.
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
          takenAs.current = { seat: trickClosedBy, nth: (takenAs.current?.nth ?? 0) + 1 };
          setTrick((t) => sweepTrick(t, origin));
          openNewTrick();
        };
        const sweepMs = reduceMotion ? 0 : SWEEP_MS;
        if (!playingOut) holdTurn(performance.now() + TRICK_BEAT_MS + sweepMs);
        trickHoldRef.current = { timer: setTimeout(collect, TRICK_BEAT_MS), collect };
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
    // Under a jump the tape says what the play lies on, not what was looked at last.
    const under = laid?.slice(0, -1);
    const beats = under ? (under.at(-1) ?? null) : beatsRef.current;
    const force = playForce(combo.type, beats?.combo.type === "bomb");
    beatsRef.current = { combo, by: lastPlayedBy };
    const grade = playGrade(combo);
    const { slots, at, reach } = placeOf(thrown.cards.length, thrown.dir, layout.scale, roomW);
    const lies = ({ combo, by }: Laid): TrickPlay => {
      const { dir, from, cards } = readThrownPlay({ combo, playedBy: by }, layout, seating);
      const key = comboKey(combo, by);
      return { key, combo, playedBy: by, dir, spec: flightSpec(key, from, placeOf(cards.length, dir, layout.scale, roomW).slots, false, reduceMotion) };
    };
    const spec = flightSpec(key, thrown.from, slots, catchUp || (playingOut && thrown.dir !== "bottom"), reduceMotion, Platform.OS !== "web", throwHeight(force, grade.height));
    const play: TrickPlay = { key, combo, playedBy: lastPlayedBy, dir: thrown.dir, spec };
    if (atRest) {
      setTrick((t) => playOnto(t, play));
      return;
    }

    // The owner's ruling: throws queued while nothing was drawn land at once and in silence, all but the newest.
    const unseen = new Set(pile.get().flights.filter((f) => f.hidden && !started.current.has(f.key)).map((f) => f.key));
    // Taken before the unseen are dropped: with nothing awaited between, the turn would pass there.
    awaitFlight(key);
    unseen.forEach((k) => k !== key && drop(k));
    const landed = {
      cards: thrown.cards.length,
      bomb: thrown.heavy,
      mine: thrown.dir === "bottom",
      goingOut: thrown.emptiedHand,
      closesRound: roundOver,
      grade,
    };
    const climbs = (combo.type === "straight" || combo.type === "royal_straight") && !spec.catchUp && !reduceMotion;
    moment({ kind: "landing", ...landed, ...(climbs && { stepMs: throwStaggerMs(false, spec.native) }) });

    const landing: LandingPayload = {
      by: lastPlayedBy,
      struck: beats && isHighPlay(beats.combo) ? beats.by : -1,
      crowned: roundOver && closureRef.current.winner >= 0 ? seatDirection(closureRef.current.winner, seating.viewerSeat, seating.players.length) : null,
      from: thrown.dir,
      tier: landingTier({ force, roundOver: roundOver, ...closureRef.current }),
      grade,
      cards: thrown.cards.length,
      span: 2 * reach,
      x: thrown.pile.x + at,
      y: thrown.pile.y,
      goingOut: thrown.emptiedHand,
      heavy: thrown.heavy,
      mine: thrown.dir === "bottom",
      catchUp,
      pulses: landingPulsesFor({ ...landed, closesMatch: roundOver && closureRef.current.matchOver }),
    };
    setTrick((t) => (under ? layTrick(t, [...under.map(lies), play]) : playOnto(t, play)));
    unseen.forEach((k) => clocks.current.delete(k));
    touched.current.delete(key);
    started.current.delete(key);
    pile.change({ flights: [...pile.get().flights.filter((x) => !unseen.has(x.key) && x.key !== key), { ...play, force, landing, roundOver: roundOver, hidden: inBackground() }] });
  }, [
    lastPlayedCombination,
    lastPlayedBy,
    trickClosedBy,
    laid,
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
    holdTurn,
    moment,
    drop,
    pile,
    setTrick,
  ]);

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
    pile.change({ flights: pile.get().flights.filter((x) => x.key !== key) });
  }, [pile]);
  const onFlightClock = useCallback((key: string, clock: FlightClock) => {
    clocks.current.set(key, clock);
  }, []);

  const endSweep = useCallback(() => {
    setTrick(sweepEnded);
    taken.set(takenAs.current);
  }, [taken, setTrick]);
  const landedAt = useAir(timeline, ({ inFlight, landsAt }) => (endedAt === null || inFlight ? null : Math.max(landsAt ?? 0, endedAt)));
  const ending = useMemo(() => (landedAt === null ? null : { landedAt }), [landedAt]);

  return {
    ending,
    pile,
    trick,
    endSweep,
    taken,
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
  pileStack: {
    alignItems: "center",
    justifyContent: "center",
    position: "relative",
  },
});
