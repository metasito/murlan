import { useState } from "react";
import { Easing, ReduceMotion, useAnimatedReaction, useSharedValue, withTiming, type SharedValue } from "react-native-reanimated";
import type { ImpactTier } from "@/components/impact";
import { usePrefersReducedMotion } from "@/lib/accessibility";
import { useOwnedValue } from "@/lib/motion";
import { NO_LANDING, type LandingSignal } from "./useFlightClock";

/**
 * `react` runs on the UI thread, on the frame the flight clock writes a landing. The last seen
 * `seq` is kept outside the reaction, which Reanimated re-registers whenever a captured value
 * changes: a landing written across a re-registration is neither dropped nor replayed.
 */
export function useLandingReaction(signal: SharedValue<LandingSignal>, react: (l: LandingSignal) => void): void {
  // The reaction's first run is a later UI job, and a flight under reduced motion lands on the
  // mount's first frame: the baseline is the mount's, not whatever that first run finds.
  const [mounted] = useState(() => signal.get().seq);
  const seen = useSharedValue(mounted);
  useAnimatedReaction(
    () => signal.value.seq,
    (seq) => {
      const last = seen.value;
      seen.value = seq;
      if (seq !== last) react(signal.value);
    }
  );
}

/** Milliseconds since the last landing that `starts` it, held once `ms` have passed, with its tier and its grade. It runs under reduced motion too, unless `starts` is told of it and says no. */
export function useLandingClock(landing: SharedValue<LandingSignal>, ms: number, starts: (l: LandingSignal, reduceMotion: boolean) => boolean) {
  const reduceMotion = usePrefersReducedMotion();
  const elapsed = useOwnedValue(ms);
  const tier = useSharedValue<ImpactTier>("single");
  const grade = useSharedValue(NO_LANDING.grade);
  useLandingReaction(landing, (l) => {
    "worklet";
    if (!starts(l, reduceMotion)) return;
    tier.set(l.tier);
    grade.set(l.grade);
    elapsed.set(0);
    elapsed.set(withTiming(ms, { duration: ms, easing: Easing.linear, reduceMotion: ReduceMotion.Never }));
  });
  return { elapsed, tier, grade };
}
