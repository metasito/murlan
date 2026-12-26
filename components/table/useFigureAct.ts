import { useCallback, useEffect, useState } from "react";
import { Easing, ReduceMotion, useAnimatedStyle, useSharedValue, withTiming } from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import type { Mood } from "@/components/parts/Eyes";
import type { OpponentSide } from "@/components/seatLayout";
import { usePrefersReducedMotion } from "@/lib/accessibility";
import { useOwnedValue } from "@/lib/motion";
import { actPose, ACTS, type Act } from "./figureActModel";
import { evenly } from "@/lib/evenly";

/** The way back from the table, for a seat on this side of it. */
const AWAY: Record<OpponentSide, { x: number; y: number }> = { top: { x: 0, y: -1 }, left: { x: -1, y: 0 }, right: { x: 1, y: 0 } };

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
