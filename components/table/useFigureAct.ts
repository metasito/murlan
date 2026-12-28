import { useCallback, useEffect, useState } from "react";
import { Easing, ReduceMotion, useAnimatedReaction, useAnimatedStyle, useSharedValue, withTiming, type SharedValue } from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import type { Mood } from "@/components/parts/Eyes";
import type { OpponentSide } from "@/components/seatLayout";
import { usePrefersReducedMotion } from "@/lib/accessibility";
import { inPixels, inSteps, useOwnedValue } from "@/lib/motion";
import { Motion } from "@/lib/theme";
import { actPose, ACTS, glance, headPose, type Act, type Watched } from "./figureActModel";
import { LAMP_SIDES } from "./lampLight";
import type { Lamps } from "./lamps";
import type { LandingSignal } from "./useFlightClock";
import { useLandingReaction } from "./useLandingReaction";
import { webDeps } from "@/lib/platform";
import { evenly } from "@/lib/evenly";

/** The way back from the table, for a seat on this side of it. */
const AWAY: Record<OpponentSide, { x: number; y: number }> = { top: { x: 0, y: -1 }, left: { x: -1, y: 0 }, right: { x: 1, y: 0 } };

const TURNS = { landing: 120, light: 180 };
/** How far the hat goes as a head turns all the way, in points of the furniture. */
const HEAD_REACH = 4;

/** Where a figure looks, its eyes first and its head after them: at the play as it lands, then with the lamp to whoever is on move. */
export function useGlance(side: OpponentSide, unit: number, landing: SharedValue<LandingSignal>, lamps?: Lamps) {
  const reduceMotion = usePrefersReducedMotion();
  const x = useOwnedValue(0);
  const y = useOwnedValue(0);
  const head = useOwnedValue(0);
  const look = (at: Watched, duration: number) => {
    "worklet";
    if (reduceMotion) return;
    const to = glance(side, at);
    const timing = { duration, easing: Easing.out(Easing.cubic), reduceMotion: ReduceMotion.Never };
    x.set(withTiming(to.x, timing));
    y.set(withTiming(to.y, timing));
    head.set(withTiming(to.head, { ...timing, duration: duration + Motion.duration.notice }));
  };
  useLandingReaction(landing, (l) => {
    "worklet";
    if (!l.catchUp) look("pile", TURNS.landing);
  });
  useAnimatedReaction(
    () => (lamps ? (LAMP_SIDES.find((of) => lamps[of].value > 0.5) ?? null) : null),
    (on, was) => {
      if (on !== null && on !== was) look(on, TURNS.light);
    },
    webDeps([lamps, side, reduceMotion, x, y, head])
  );
  const eyes = useAnimatedStyle(() => ({ transform: [{ translateX: inSteps(x.value * unit, 3) }, { translateY: inSteps(y.value * unit, 3) }] }));
  const turned = useAnimatedStyle(() => {
    const pose = headPose(inPixels(head.value, HEAD_REACH * unit));
    return { transform: [{ translateX: pose.x * unit }, { rotate: `${pose.rot}deg` }] };
  });
  return { eyes, head: turned };
}

/** A seat's figure answering what happens: `play` runs on either thread, moves it and lends it a face; then it stands as it did, and nothing runs. */
export function useFigureAct(side: OpponentSide, unit: number) {
  const reduceMotion = usePrefersReducedMotion();
  const [face, setFace] = useState<{ act: Act; nth: number } | null>(null);
  const act = useSharedValue<Act>("nod");
  const elapsed = useOwnedValue(0);
  const feel = useCallback((next: Act) => setFace((was) => ({ act: next, nth: (was?.nth ?? 0) + 1 })), []);
  const play = useCallback(
    (next: Act) => {
      "worklet";
      // A calm act lends no face, so an ordinary play renders nothing.
      if (ACTS[next].mood !== "calm") scheduleOnRN(feel, next);
      if (reduceMotion) return;
      const { moves } = ACTS[next];
      // The least of them, and never at the cost of one that is under way.
      if (next === "puts" && elapsed.get() > 0 && elapsed.get() < ACTS[act.get()].moves) return;
      act.set(next);
      elapsed.set(0);
      elapsed.set(withTiming(moves, { duration: moves, easing: Easing.linear, reduceMotion: ReduceMotion.Never }));
    },
    [act, elapsed, feel, reduceMotion]
  );
  useEffect(() => {
    if (!face) return;
    const id = setTimeout(() => setFace(null), ACTS[face.act].feels);
    return () => clearTimeout(id);
  }, [face]);
  const away = AWAY[side];
  const style = useAnimatedStyle(() => {
    const { x, y, scale, rot } = actPose(act.value, elapsed.value, away);
    return { transform: [{ translateX: x * unit }, { translateY: y * unit }, { rotate: `${rot}deg` }, ...evenly(scale)] };
  });
  const mood: Mood = face ? ACTS[face.act].mood : "calm";
  return { style, mood, play };
}
