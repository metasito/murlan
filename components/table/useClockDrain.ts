import { useEffect } from "react";
import { cancelAnimation, Easing, ReduceMotion, withTiming, type SharedValue } from "react-native-reanimated";
import { usePrefersReducedMotion } from "@/lib/accessibility";
import { useOwnedValue } from "@/lib/motion";
import { useSecondsLeft, type CountdownClock } from "./countdown";

/** The share of the turn's clock still to run, from 1 to 0: one timing on the UI thread, stopped by a hold; under reduced motion it steps with the seconds drawn beside it. */
export function useClockDrain(clock: CountdownClock, on: boolean): SharedValue<number> {
  const left = useOwnedValue(1);
  const reduceMotion = usePrefersReducedMotion();
  const secondsLeft = useSecondsLeft(clock, on && reduceMotion);
  const { key, seconds, counting, elapsedMs } = clock;
  useEffect(() => {
    if (!on || reduceMotion || seconds <= 0) return;
    const leftMs = Math.max(seconds * 1000 - elapsedMs(), 0);
    left.set(leftMs / (seconds * 1000));
    if (counting) left.set(withTiming(0, { duration: leftMs, easing: Easing.linear, reduceMotion: ReduceMotion.Never }));
    return () => cancelAnimation(left);
  }, [on, reduceMotion, key, seconds, counting, elapsedMs, left]);
  useEffect(() => {
    if (on && reduceMotion && seconds > 0) left.set(secondsLeft / seconds);
  }, [on, reduceMotion, seconds, secondsLeft, left]);
  return left;
}
