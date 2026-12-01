import { useCallback, useEffect, useRef, useState } from "react";
import type { ViewStyle } from "react-native";
import {
  useAnimatedStyle,
  useDerivedValue,
  useSharedValue,
  withTiming,
  withSequence,
  cancelAnimation,
  Easing,
  ReduceMotion,
  type AnimatedStyle,
  type SharedValue,
} from "react-native-reanimated";
import type { LastMove } from "@/lib/game/gameEngine";
import { usePrefersReducedMotion } from "@/lib/accessibility";
import { useScreenShakeEnabled } from "@/lib/screenShake";
import { scheduleOnRN } from "react-native-worklets";
import { traumaFor, shakeOffset, shakeAmplitudeFor } from "@/components/impact";
import { moveSince } from "@/lib/game/moves";
import { cancelLandingPulses, runLandingPulses } from "@/lib/device/feedback";
import type { RoundOutcome } from "@/lib/game/matchState";
import { Hold, Motion, motionMs } from "@/lib/theme";
import { traceOnset, useTraceSource } from "@/lib/e2eTrace";
import { useLoop, useOwnedValue } from "@/lib/motion";
import { useLandingReaction } from "@/components/table/useLandingReaction";
import type { LandingSignal } from "@/components/table/useFlightClock";
import type { TableTimeline } from "@/components/table/tableTimeline";
import type { TableMotion } from "@/components/table/cardRects";

// The refusal shake on GIOCA: deliberately a third of the bomb's amplitude —
// it is a "no", not an event. One leg duration for all four legs.
const BTN_REJECT_TRAVEL = 3;
const BTN_REJECT_LEG_MS = 40;

// The bomb's "kick": the whole table jolting off the impact, verbatim off the
// prototype's own `kick` keyframe — a punch-in scale held briefly, then a
// decaying series of jolts back to rest. `x`/`y` are `* scale`; `ms` never is.
const KICK_MS = 1600;
const KICK_EASING = Easing.bezier(0.33, 0.09, 0.2, 0.98);
const KICK_PUNCH_MS = 144;
const KICK_SETTLE_MS = 112;
const KICK_SCALE_PEAK = 1.012;
const KICK_SCALE_SETTLE = 1.006;
/**
 * Each jolt's stop and how long the table takes to reach it — the gaps between
 * the keyframe's own percents (0, 9, 16, 26, 36, 48, 60, 74, 100 of KICK_MS).
 * The first covers two of them: the table holds square through the punch-in,
 * so the jolt only starts once the scale has settled.
 */
export const KICK_JOLTS = [
  { x: -9, y: 5, ms: KICK_PUNCH_MS + KICK_SETTLE_MS },
  { x: 9, y: -5, ms: 160 },
  { x: -6, y: -3, ms: 160 },
  { x: 5, y: 3, ms: 192 },
  { x: -3, y: -1, ms: 192 },
  { x: 2, y: 1, ms: 224 },
  { x: 0, y: 0, ms: 416 },
] as const;

interface TableFeedbackState {
  isMyTurn: boolean;
  isFinished: boolean;
  canPass: boolean;
  lastMove: LastMove;
  /** The play the pile last took (`lastPlayedBy`, which a closing pass leaves naming the trick's winner) is the viewer's side's. */
  pileIsOurs: boolean;
  /** GameTable's `scrubbed`. */
  scrubbed?: boolean;
  roundOver: boolean;
  /** The round's, `"pending"` until it is scored (`scoredOutcome`). */
  outcome: RoundOutcome;
  /** The match's once it is decided, `"pending"` until then; its sting replaces the round's. */
  matchOutcome: RoundOutcome;
  /** The table's own scale — the kick's travel and the burst's size read off it. */
  scale: number;
  /** Written by the flight clock on the contact frame; the shake, the kick and the landing pulses react to it. */
  landing: SharedValue<LandingSignal>;
  /** Every cue goes out through it, at its flight's reported times. */
  timeline: Pick<TableTimeline, "moment">;
}

/**
 * `currentTurnIndex`, held back until `handsOffAt` of the card that handed the turn over — the
 * lamp and the seat rings follow this. Call it after `usePileFlight`, whose effect awaits the throw.
 */
export function useShownTurn(currentTurnIndex: number, timeline: Pick<TableTimeline, "handsOffAt" | "pending">): number {
  const { handsOffAt, pending } = timeline;
  const [turn, setTurn] = useState({ seat: currentTurnIndex, shown: currentTurnIndex });
  if (turn.seat !== currentTurnIndex) setTurn({ seat: currentTurnIndex, shown: turn.shown });
  useEffect(() => {
    if (turn.shown === turn.seat || pending()) return;
    const reveal = () => {
      traceOnset("moment", "handoff");
      setTurn((t) => ({ ...t, shown: t.seat }));
    };
    const wait = (handsOffAt ?? 0) - performance.now();
    if (wait <= 0) return reveal();
    const id = setTimeout(reveal, wait);
    return () => clearTimeout(id);
  }, [turn, handsOffAt, pending]);
  return turn.shown;
}

interface TableFeedback {
  passaFlashStyle: AnimatedStyle<ViewStyle>;
  kickStyle: AnimatedStyle<ViewStyle>;
  /** Driven by `rejectPlay`; GiocaButton folds it into its own press style. */
  giocaRejectX: SharedValue<number>;
  rejectPlay: () => void;
  /** Driven by `rejectPass`; PassaButton folds it into its own press style. */
  passaRejectX: SharedValue<number>;
  rejectPass: () => void;
  /** The escalation's own shake (#763): a translate, decaying to rest. */
  shakeStyle: AnimatedStyle<ViewStyle>;
  tableMotion: SharedValue<TableMotion>;
}

/**
 * The kick and reject animations: the values, the style that reads them and
 * the two callbacks that write them, all in the one hook.
 *
 * They are together because the compiler will not compile them apart, and each
 * of the four other arrangements is refused for a different reason: writing a
 * value the same function used in an effect, writing one another hook returned,
 * writing one passed to a hook — which a dependency array is. What is left is
 * the shape the compiler names itself, *modify it where it is constructed*,
 * with the writers as plain closures. `components/table/hand.tsx` arrives at
 * the same place from the other side, with its gesture.
 */
function useImpactFeedback(landing: SharedValue<LandingSignal>, reduceMotion: boolean, screenShake: boolean, scale: number) {
  const kickX = useOwnedValue(0);
  const kickY = useOwnedValue(0);
  const kickScale = useOwnedValue(1);
  const giocaRejectX = useOwnedValue(0);
  const passaRejectX = useOwnedValue(0);
  // The escalation's own shake (#763): a trauma peak, an elapsed clock and the
  // decay window that landed with it — `shakeOffset` reads all four back
  // every frame, riding the table #101 settled — never a second amplitude
  // authored here. `shakeAmpX`/`Y` carry `shakeAmplitudeFor(tier)` (#796):
  // which peak a landing reads is decided once, when it fires, not
  // re-derived every frame from a tier this hook does not otherwise keep.
  const shakeTrauma = useSharedValue(0);
  const shakeElapsed = useOwnedValue(0);
  const shakeDecayMs = useSharedValue(0);
  const shakeAmpX = useSharedValue(0);
  const shakeAmpY = useSharedValue(0);
  const shakeAmpRotate = useSharedValue(0);

  const reduceMotionRef = useRef(reduceMotion);
  useEffect(() => {
    reduceMotionRef.current = reduceMotion;
  }, [reduceMotion]);

  // The pulses are not motion, so reduced motion keeps them (ADR-0009 §2). `traumaFor` answers 0
  // under reduced motion or with the shake off, and `motionMs` collapses the decay the same way.
  const decayMs = motionMs("shake", reduceMotion);
  const kicks = !reduceMotion && screenShake;
  useLandingReaction(landing, (l) => {
    "worklet";
    runLandingPulses(l.pulses);
    if (l.heavy && kicks) {
      const e = KICK_EASING;
      const jolt = (axis: "x" | "y") =>
        withSequence(...KICK_JOLTS.map((j) => withTiming(j[axis] * scale, { duration: j.ms, easing: e })));
      kickScale.set(
        withSequence(
          withTiming(KICK_SCALE_PEAK, { duration: KICK_PUNCH_MS, easing: e }),
          withTiming(KICK_SCALE_SETTLE, { duration: KICK_SETTLE_MS, easing: e }),
          withTiming(1, { duration: KICK_MS - KICK_PUNCH_MS - KICK_SETTLE_MS, easing: e })
        )
      );
      kickX.set(jolt("x"));
      kickY.set(jolt("y"));
    }
    const trauma = traumaFor(l.tier, reduceMotion, !screenShake);
    const amplitude = shakeAmplitudeFor(l.tier);
    shakeTrauma.set(trauma);
    shakeDecayMs.set(decayMs);
    shakeAmpX.set(amplitude.x);
    shakeAmpY.set(amplitude.y);
    shakeAmpRotate.set(amplitude.rotate);
    cancelAnimation(shakeElapsed);
    shakeElapsed.set(0);
    if (trauma === 0) return;
    scheduleOnRN(traceOnset, "moment", l.tier);
    shakeElapsed.set(withTiming(decayMs, { duration: decayMs, easing: Easing.linear, reduceMotion: ReduceMotion.Never }));
  });

  const reject = (x: SharedValue<number>) => {
    if (reduceMotionRef.current) return;
    x.set(
      withSequence(
        withTiming(BTN_REJECT_TRAVEL, { duration: BTN_REJECT_LEG_MS }),
        withTiming(-BTN_REJECT_TRAVEL, { duration: BTN_REJECT_LEG_MS }),
        withTiming(BTN_REJECT_TRAVEL, { duration: BTN_REJECT_LEG_MS }),
        withTiming(0, { duration: BTN_REJECT_LEG_MS })
      )
    );
  };

  const tableMotion = useDerivedValue<TableMotion>(() => {
    const shake = shakeOffset(shakeTrauma.value, shakeElapsed.value, shakeDecayMs.value, scale, {
      x: shakeAmpX.value,
      y: shakeAmpY.value,
      rotate: shakeAmpRotate.value,
    });
    return { kx: kickX.value, ky: kickY.value, ks: kickScale.value, shx: shake.x, shy: shake.y, shr: shake.rotate };
  });
  const kickStyle = useAnimatedStyle(() => {
    const m = tableMotion.value;
    return { transform: [{ translateX: m.kx }, { translateY: m.ky }, { scale: m.ks }] };
  });
  const shakeStyle = useAnimatedStyle(() => {
    const m = tableMotion.value;
    return { transform: [{ translateX: m.shx }, { translateY: m.shy }, { rotate: `${m.shr}deg` }] };
  });
  useTraceSource("shake", () =>
    shakeOffset(shakeTrauma.value, shakeElapsed.value, shakeDecayMs.value, scale, {
      x: shakeAmpX.value,
      y: shakeAmpY.value,
      rotate: shakeAmpRotate.value,
    })
  );

  // A plain closure: the compiler refuses a function that writes a shared value if that function
  // was passed to a hook. The ref holds the first render's, which reads its input through a ref.
  const writers = useRef({ reject });
  const rejectPlay = useCallback(() => writers.current.reject(giocaRejectX), [giocaRejectX]);
  const rejectPass = useCallback(() => writers.current.reject(passaRejectX), [passaRejectX]);

  return { kickStyle, giocaRejectX, rejectPlay, passaRejectX, rejectPass, shakeStyle, tableMotion };
}

export function useTableFeedback({
  isMyTurn,
  isFinished,
  canPass,
  lastMove,
  pileIsOurs,
  scrubbed = false,
  roundOver,
  outcome,
  matchOutcome,
  scale,
  landing,
  timeline,
}: TableFeedbackState): TableFeedback {
  const reduceMotion = usePrefersReducedMotion();
  const screenShake = useScreenShakeEnabled();
  const prevMyTurnRef = useRef(false);
  const prevRoundOverRef = useRef(false);
  // Seeded from the state the table mounts on, so rejoining mid-round does not
  // replay the passes that happened before the viewer arrived.
  const seenMoveRef = useRef(lastMove);
  // Steady-state emphasis is opacity and glow, never scale: a fractional scale
  // on a view containing text makes React Native resample the already-rasterised
  // glyphs, and PASSA/GIOCA read as blurry for as long as it is applied.
  //
  // The two scales on the table are both moments no one reads through — the
  // buttons' own press (`usePressScale`, components/table/actions.tsx), which lasts as long as
  // a finger is down, and the bomb's punch-in below, which peaks at 1.012 and
  // decays back to 1 within the one beat.
  const passaFlashVal = useOwnedValue(0);
  const { kickStyle, giocaRejectX, rejectPlay, passaRejectX, rejectPass, shakeStyle, tableMotion } = useImpactFeedback(landing, reduceMotion, screenShake, scale);

  const { moment } = timeline;
  useEffect(() => () => cancelLandingPulses(), []);

  useEffect(() => {
    if (isMyTurn && !isFinished && !roundOver && !prevMyTurnRef.current) moment({ kind: "turn" }, "handoff");
    prevMyTurnRef.current = isMyTurn;
  }, [isMyTurn, isFinished, roundOver, moment]);

  // A pass moves nothing on the felt, so the sound is the whole event. Keyed
  // on the state the pass produced, not the tap, so a bot, an opponent and the
  // server moving for a seat all announce themselves identically.
  useEffect(() => {
    const move = moveSince(seenMoveRef.current, lastMove);
    seenMoveRef.current = lastMove;
    if (scrubbed || move?.kind !== "pass") return;
    moment({ kind: "pass" });
    if (move.closedTrick) moment({ kind: "trickWon", mine: pileIsOurs });
  }, [lastMove, scrubbed, pileIsOurs, moment]);

  useEffect(() => {
    // Reset on the way back down so a rematch — which never unmounts the
    // table — gets its own win/lose sting instead of staying silent.
    if (!roundOver) {
      prevRoundOverRef.current = false;
      return;
    }
    if (prevRoundOverRef.current) return;
    // The round/match shake itself is NOT fired here: it reacts to the
    // winning card's own landing signal, on its contact frame.
    // Online, `roundOver` reaches this effect (`game:state`) a render ahead of
    // the scores that decide it (`game:round_over`, unawaited server-side and
    // strictly later) — `"pending"` is that gap. Latching here would freeze
    // the decision on data that was never real; returning without touching
    // the ref lets the next render, carrying the real scores, run this
    // same effect again instead.
    // The sting is placed in the engine ahead of time, so leaving the
    // table cannot cancel it (#5).
    if (outcome === "pending") return;
    prevRoundOverRef.current = true;
    moment(
      matchOutcome !== "pending" ? { kind: "matchOver", outcome: matchOutcome } : { kind: "roundOver", outcome },
      "landing",
      Hold.sting
    );
  }, [roundOver, outcome, matchOutcome, moment]);

  // PASSA flash the moment passing becomes possible. `canPass` already folds in
  // whose turn it is, whether the viewer has finished, and whether the round is
  // new, so the transition into it is the whole trigger.
  useEffect(() => {
    if (canPass && !reduceMotion) {
      passaFlashVal.set(
        withSequence(
          withTiming(1, { duration: Motion.duration.shift }),
          withTiming(0, { duration: Motion.duration.travel })
        )
      );
    }
  }, [canPass, reduceMotion, passaFlashVal]);

  const passaFlashStyle = useAnimatedStyle(() => ({ opacity: passaFlashVal.value }));

  return {
    passaFlashStyle,
    kickStyle,
    giocaRejectX,
    rejectPlay,
    passaRejectX,
    rejectPass,
    shakeStyle,
    tableMotion,
  };
}

/** GIOCA's own cues: the bloom while a staged play is legal, the flash as the staging changes. */
export function useGiocaCues(playable: boolean, selectedCount: number, onMove: boolean) {
  const reduceMotion = usePrefersReducedMotion();
  const flash = useOwnedValue(0);
  const glow = useOwnedValue(0);

  const blooming = playable && !reduceMotion;
  useLoop(glow, blooming ? () => {
    const breath = (to: number) =>
      withTiming(to, { duration: Motion.duration.dwell, easing: Easing.inOut(Easing.sin) });
    return { cycle: withSequence(breath(1.0), breath(0.35)) };
  } : null);
  useEffect(() => {
    if (!blooming) glow.set(reduceMotion && playable ? 0.6 : withTiming(0, { duration: Motion.duration.tap }));
  }, [blooming, playable, reduceMotion, glow]);

  // Seeded with the count it mounts over: GIOCA remounts when the seat stops spectating, and a
  // staging that was already there is no change to flash for.
  const prevSelectedLen = useRef(selectedCount);
  useEffect(() => {
    if (selectedCount > 0 && onMove && prevSelectedLen.current !== selectedCount && !reduceMotion) {
      flash.set(
        withSequence(
          withTiming(1, { duration: Motion.duration.tap }),
          withTiming(0, { duration: Motion.duration.shift })
        )
      );
    }
    prevSelectedLen.current = selectedCount;
  }, [selectedCount, onMove, reduceMotion, flash]);

  const flashStyle = useAnimatedStyle(() => ({ opacity: flash.value }));
  // Opacity only, on the childless sibling behind the button. A shadow written
  // per frame is main-thread paint the browser cannot composite.
  const glowStyle = useAnimatedStyle(() => ({ opacity: glow.value }));
  return { flashStyle, glowStyle };
}
