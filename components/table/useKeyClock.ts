import { useEffect, useState } from "react";
import { cancelAnimation, Easing, withTiming, type SharedValue } from "react-native-reanimated";
import { usePrefersReducedMotion } from "@/lib/accessibility";
import { useOwnedValue } from "@/lib/motion";
import { CLOCK_RUNNING_OUT_SECONDS, keyClockShows, urgentThresholdSeconds } from "@/components/turnTimerUi";
import { wholeSeconds, type CountdownClock } from "./countdown";

/** Past 1: the ring is not drawn. */
export const KEY_CLOCK_HIDDEN = 2;

/**
 * The share of the urgent window left on the viewer's own clock, for the keys' ring: one value for
 * both keys, stepped by the UI thread, and whether the clock has reached the last seconds the turn
 * chip burns ember for. Nothing runs before the window opens, so a turn at rest draws nothing. A
 * hold stops it where it stands; under reduced motion it steps once a second instead of sweeping.
 */
export function useKeyClock(clock: CountdownClock, on: boolean): { left: SharedValue<number>; ember: boolean } {
  const left = useOwnedValue(KEY_CLOCK_HIDDEN);
  const reduceMotion = usePrefersReducedMotion();
  const [emberFor, setEmberFor] = useState<string | null>(null);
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
    const leftMs = Math.max(seconds * 1000 - elapsedMs(), 0);
    const share = (ms: number) => (keyClockShows(ms, seconds) ? ms / urgentMs : KEY_CLOCK_HIDDEN);
    const timers: ReturnType<typeof setTimeout>[] = [];
    timers.push(setTimeout(() => setEmberFor(key), Math.max(0, leftMs - CLOCK_RUNNING_OUT_SECONDS * 1000)));
    if (reduceMotion) {
      const tick = (ms: number) => {
        const shown = wholeSeconds(ms);
        left.set(share(shown * 1000));
        const next = Math.min((shown - 1) * 1000, urgentMs);
        if (next >= 0) timers.push(setTimeout(() => tick(next), ms - next));
      };
      tick(leftMs);
    } else {
      const run = (ms: number) => {
        left.set(ms / urgentMs);
        left.set(withTiming(0, { duration: ms, easing: Easing.linear }));
      };
      if (leftMs > urgentMs) {
        left.set(KEY_CLOCK_HIDDEN);
        timers.push(setTimeout(() => run(urgentMs), leftMs - urgentMs));
      } else run(leftMs);
    }
    return () => {
      timers.forEach(clearTimeout);
      cancelAnimation(left);
    };
  }, [on, key, counting, seconds, elapsedMs, reduceMotion, left]);
  return { left, ember: on && emberFor === key };
}
