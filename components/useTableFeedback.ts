import { useCallback, useEffect, useRef, useState } from "react";
import type { ViewStyle } from "react-native";
import {
  useAnimatedStyle,
  useDerivedValue,
  useSharedValue,
  withTiming,
  withSequence,
  Easing,
  ReduceMotion,
  type AnimatedStyle,
  type SharedValue,
} from "react-native-reanimated";
import type { LastMove } from "@/lib/game/gameEngine";
import { usePrefersReducedMotion } from "@/lib/accessibility";
import { useScreenShakeEnabled } from "@/lib/screenShake";
import { scheduleOnRN } from "react-native-worklets";
import { shakeMs, swayShare, tableShake } from "@/components/impact";
import { moveSince } from "@/lib/game/moves";
import { cancelLandingPulses, runLandingPulses } from "@/lib/device/feedback";
import { useOrientedWindow } from "@/lib/device/orientation";
import type { RoundOutcome } from "@/lib/game/matchState";
import { Hold, Motion } from "@/lib/theme";
import { traceOnset, useTraceSource } from "@/lib/e2eTrace";
import { inSteps, useOwnedValue } from "@/lib/motion";
import { viewerOwnsSeat } from "@/components/seatLayout";
import { useLandingReaction } from "@/components/table/useLandingReaction";
import { NO_LANDING, type LandingSignal } from "@/components/table/useFlightClock";
import type { TableTimeline } from "@/components/table/tableTimeline";
import { TABLE_AT_REST, type TableMotion } from "@/components/table/cardRects";
import { evenly } from "@/lib/evenly";

/** The refusal's shake, on the key and on the cards it refused: there and back three times. */
const REJECT = { travel: 6, turns: 2, legMs: 55 };

interface TableFeedbackState {
  isMyTurn: boolean;
  isFinished: boolean;
  canPass: boolean;
  lastMove: LastMove;
  /** The play the pile last took (`lastPlayedBy`, which a closing pass leaves naming the trick's winner) is the viewer's side's. */
  pileIsOurs: boolean;
  viewerSeat: number;
  spectating: boolean;
  /** GameTable's `scrubbed`. */
  scrubbed?: boolean;
  roundOver: boolean;
  /** The round's, `"pending"` until it is scored (`scoredOutcome`). */
  outcome: RoundOutcome;
  /** The match's once it is decided, `"pending"` until then; its sting replaces the round's. */
  matchOutcome: RoundOutcome;
  /** The table's own scale, which its shake reads off. */
  scale: number;
  /** Written by the flight clock on the contact frame; the shake and the landing pulses react to it. */
  landing: SharedValue<LandingSignal>;
  /** Every cue goes out through it, at its flight's reported times. */
  timeline: Pick<TableTimeline, "moment">;
}

/** The turn the table shows. A store, not state: it is told to who shows it (`TableTurnProvider`), and not to the table. */
export interface ShownTurn { now: () => number; subscribe: (told: () => void) => () => void }

function createShownTurn(first: number): ShownTurn & { pass: (seat: number) => void } {
  let shown = first;
  const listeners = new Set<() => void>();
  return {
    now: () => shown,
    subscribe: (told) => {
      listeners.add(told);
      return () => void listeners.delete(told);
    },
    pass: (seat) => {
      shown = seat;
      listeners.forEach((told) => told());
    },
  };
}

/**
 * `currentTurnIndex`, held back until `handsOffAt` of the card that handed the turn over, or with `withLanding` until it lands — the
 * light and the seat rings follow this — and until a taken trick has reached its winner. Call it after `usePileFlight`, whose effect awaits the throw.
 */
export function useShownTurn(currentTurnIndex: number, timeline: Pick<TableTimeline, "air" | "subscribe" | "pending" | "turnHeldUntil">, withLanding = false): ShownTurn {
  const { air, subscribe, pending, turnHeldUntil } = timeline;
  const [turn] = useState(() => createShownTurn(currentTurnIndex));
  useEffect(() => {
    if (turn.now() === currentTurnIndex) return;
    let due: ReturnType<typeof setTimeout> | undefined;
    let passed = false;
    const reveal = () => {
      passed = true;
      traceOnset("moment", "handoff");
      turn.pass(currentTurnIndex);
    };
    const plan = () => {
      clearTimeout(due);
      if (passed || pending()) return;
      const { landsAt, handsOffAt } = air();
      const wait = Math.max((withLanding ? landsAt : handsOffAt) ?? 0, turnHeldUntil()) - performance.now();
      if (wait <= 0) reveal();
      else due = setTimeout(reveal, wait);
    };
    plan();
    const leave = subscribe(plan);
    return () => {
      leave();
      clearTimeout(due);
    };
  }, [turn, currentTurnIndex, withLanding, air, subscribe, pending, turnHeldUntil]);
  return turn;
}

interface TableFeedback {
  passaFlashStyle: AnimatedStyle<ViewStyle>;
  /** Driven by `rejectPlay`; GiocaButton folds it into its own press style. */
  giocaRejectX: SharedValue<number>;
  rejectPlay: () => void;
  /** Driven by `rejectPass`; PassaButton folds it into its own press style. */
  passaRejectX: SharedValue<number>;
  rejectPass: () => void;
  /** The table struck by a landing, worn by the cloth and by everything lying on it. */
  shakeStyle: AnimatedStyle<ViewStyle>;
  tableMotion: SharedValue<TableMotion>;
}

/**
 * The shake and reject animations: the values, the style that reads them and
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
  const giocaRejectX = useOwnedValue(0);
  const passaRejectX = useOwnedValue(0);
  const struck = useOwnedValue(Number.POSITIVE_INFINITY);
  const sway = scale * swayShare(useOrientedWindow().width);
  const by = useSharedValue<Pick<LandingSignal, "tier" | "grade">>(NO_LANDING);

  const reduceMotionRef = useRef(reduceMotion);
  useEffect(() => {
    reduceMotionRef.current = reduceMotion;
  }, [reduceMotion]);

  // The pulses are not motion, so reduced motion keeps them (ADR-0009 §2).
  useLandingReaction(landing, (l) => {
    "worklet";
    runLandingPulses(l.pulses);
    const ms = shakeMs(l.tier, reduceMotion, !screenShake, l.grade.height);
    if (ms === 0) return;
    scheduleOnRN(traceOnset, "moment", l.tier);
    by.set({ tier: l.tier, grade: l.grade });
    struck.set(0);
    struck.set(withTiming(ms, { duration: ms, easing: Easing.linear, reduceMotion: ReduceMotion.Never }));
  });

  const reject = (x: SharedValue<number>) => {
    if (reduceMotionRef.current) return;
    const legs = 2 * REJECT.turns;
    x.set(withSequence(...Array.from({ length: legs }, (_, i) => withTiming(i === legs - 1 ? 0 : i % 2 ? -REJECT.travel : REJECT.travel, { duration: REJECT.legMs }))));
  };

  const tableMotion = useDerivedValue<TableMotion>(() => {
    const s = tableShake(struck.value, by.value.tier, by.value.grade.height);
    // By steps of a pixel at the window's edge: the whole table is drawn anew at each.
    return { ...TABLE_AT_REST, kx: inSteps(s.x * sway, 3), ky: inSteps(s.y * scale, 3), ks: inSteps(s.scale, 1000), shr: inSteps(s.rot, 20) };
  });
  const shakeStyle = useAnimatedStyle(() => {
    const { kx, ky, ks, shr } = tableMotion.value;
    return { transform: [{ translateX: kx }, { translateY: ky }, { rotate: `${shr}deg` }, ...evenly(ks)] };
  });
  useTraceSource("shake", () => {
    "worklet";
    const s = tableShake(struck.value, by.value.tier, by.value.grade.height);
    return { x: s.x * sway, y: s.y * scale, rotate: s.rot };
  });

  // A plain closure: the compiler refuses a function that writes a shared value if that function
  // was passed to a hook. The ref holds the first render's, which reads its input through a ref.
  const writers = useRef({ reject });
  const rejectPlay = useCallback(() => writers.current.reject(giocaRejectX), [giocaRejectX]);
  const rejectPass = useCallback(() => writers.current.reject(passaRejectX), [passaRejectX]);

  return { giocaRejectX, rejectPlay, passaRejectX, rejectPass, shakeStyle, tableMotion };
}

export function useTableFeedback({
  isMyTurn,
  isFinished,
  canPass,
  lastMove,
  pileIsOurs,
  viewerSeat,
  spectating,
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
  const passaFlashVal = useOwnedValue(0);
  const { giocaRejectX, rejectPlay, passaRejectX, rejectPass, shakeStyle, tableMotion } = useImpactFeedback(landing, reduceMotion, screenShake, scale);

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
    moment({ kind: "pass", mine: viewerOwnsSeat(move.seat, viewerSeat, spectating) });
    if (move.closedTrick) moment({ kind: "trickWon", mine: pileIsOurs });
  }, [lastMove, scrubbed, pileIsOurs, viewerSeat, spectating, moment]);

  useEffect(() => {
    // Reset on the way back down so a rematch — which never unmounts the
    // table — gets its own win/lose sting instead of staying silent.
    if (!roundOver) {
      prevRoundOverRef.current = false;
      return;
    }
    if (prevRoundOverRef.current) return;
    // The table's shake is NOT fired here: it reacts to the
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
    giocaRejectX,
    rejectPlay,
    passaRejectX,
    rejectPass,
    shakeStyle,
    tableMotion,
  };
}

/** GIOCA's own cues: the flash as the staging changes, and one soft swell as the key comes alive. */
export function useGiocaCues(selectedCount: number, onMove: boolean, ready: boolean) {
  const reduceMotion = usePrefersReducedMotion();
  const flash = useOwnedValue(0);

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

  const swell = useOwnedValue(0);
  const wasReady = useRef(ready);
  useEffect(() => {
    if (ready && !wasReady.current && !reduceMotion) {
      swell.set(withSequence(withTiming(1, { duration: Motion.duration.tap, easing: Easing.out(Easing.quad) }), withTiming(0, { duration: Motion.duration.shift, easing: Easing.inOut(Easing.quad) })));
    }
    wasReady.current = ready;
  }, [ready, reduceMotion, swell]);

  const flashStyle = useAnimatedStyle(() => ({ opacity: flash.value }));
  return { flashStyle, swell };
}
