import { useEffect } from "react";
import { cancelAnimation, Easing, withTiming, type SharedValue } from "react-native-reanimated";
import { usePrefersReducedMotion } from "@/lib/accessibility";
import { uiFeedback } from "@/lib/device/feedback";
import { useOwnedValue } from "@/lib/motion";
import { KEY_TICK_SECONDS, urgentThresholdSeconds } from "@/components/turnTimerUi";
import type { CountdownClock } from "./countdown";

/** Past 1: the ring is not drawn. */
export const KEY_CLOCK_HIDDEN = 2;

/**
 * The share of the urgent window left on the viewer's own clock, for the keys' ring: one value for
 * both keys, stepped by the UI thread. Nothing runs before the window opens, so a turn at rest draws
 * nothing. A hold stops it where it stands; under reduced motion it stands full until the turn ends.
 * The tick sounds only when the clock runs through `KEY_TICK_SECONDS`, never on a resume past it.
 */
export function useKeyClock(clock: CountdownClock, on: boolean): SharedValue<number> {
  const left = useOwnedValue(KEY_CLOCK_HIDDEN);
  const reduceMotion = usePrefersReducedMotion();
  const { key, seconds, counting, elapsedMs } = clock;
  useEffect(() => {
    if (!on) {
      cancelAnimation(left);
      left.set(KEY_CLOCK_HIDDEN);
      return;
    }
    if (!counting) {
      cancelAnimation(left);
      return;
    }
    const urgentMs = urgentThresholdSeconds(seconds) * 1000;
    const tickMs = KEY_TICK_SECONDS * 1000;
    const leftMs = Math.max(seconds * 1000 - elapsedMs(), 0);
    const run = (ms: number) => {
      left.set(reduceMotion ? 1 : ms / urgentMs);
      if (!reduceMotion) left.set(withTiming(0, { duration: ms, easing: Easing.linear }));
    };
    const timers: ReturnType<typeof setTimeout>[] = [];
    if (leftMs > urgentMs) {
      left.set(KEY_CLOCK_HIDDEN);
      timers.push(setTimeout(() => run(urgentMs), leftMs - urgentMs));
    } else run(leftMs);
    if (leftMs > tickMs) timers.push(setTimeout(() => uiFeedback("light"), leftMs - tickMs));
    return () => {
      timers.forEach(clearTimeout);
      cancelAnimation(left);
    };
  }, [on, key, counting, seconds, elapsedMs, reduceMotion, left]);
  return left;
}
