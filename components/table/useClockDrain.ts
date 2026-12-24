import { useEffect } from "react";
import { withTiming, type SharedValue } from "react-native-reanimated";
import { usePrefersReducedMotion } from "@/lib/accessibility";
import { useOwnedValue } from "@/lib/motion";
import { Motion } from "@/lib/tokens";
import { useSecondsLeft, type CountdownClock } from "./countdown";

/** The share of the turn's clock still to run, from 1 to 0: it steps with the seconds drawn beside it, so a table waiting for a play draws nothing between two of them. */
export function useClockDrain(clock: CountdownClock, on: boolean): SharedValue<number> {
  const { seconds } = clock;
  const secondsLeft = useSecondsLeft(clock, on);
  const share = seconds > 0 ? secondsLeft / seconds : 1;
  const left = useOwnedValue(share);
  const reduceMotion = usePrefersReducedMotion();
  useEffect(() => {
    if (on) left.set(reduceMotion ? share : withTiming(share, { duration: Motion.duration.tap }));
  }, [on, reduceMotion, share, left]);
  return left;
}
