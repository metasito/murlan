import { useEffect, useState } from "react";
import { Easing, FadeInDown, FadeInLeft, FadeInUp, FadeOut, ReduceMotion, useAnimatedStyle, withTiming } from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { usePrefersReducedMotion } from "@/lib/accessibility";
import { useOwnedValue } from "@/lib/motion";
import { Motion } from "@/lib/theme";
import { evenly } from "@/lib/evenly";

/** How everything that opens over a screen arrives: a short way out of the side it belongs to. */
export const SheetIn = {
  below: FadeInDown.duration(Motion.duration.shift),
  left: FadeInLeft.duration(Motion.duration.shift),
  above: FadeInUp.duration(Motion.duration.shift),
};

/** What stands on its own lands from a little smaller and lower, solid after this part of the way. */
const LANDING = { lower: 14, smaller: 0.06, solid: 0.2 };

/** Not an `entering`: on the web that fixes the place and size of what it moved once it has played, and what stands inside can still change. */
export function useLanding() {
  const reduceMotion = usePrefersReducedMotion();
  const landed = useOwnedValue(reduceMotion ? 1 : 0);
  useEffect(() => {
    if (!reduceMotion) landed.set(withTiming(1, { duration: Motion.duration.shift, easing: Easing.out(Easing.cubic) }));
  }, [landed, reduceMotion]);
  return useAnimatedStyle(() => {
    const left = 1 - landed.get();
    return { opacity: Math.min(1, landed.get() / LANDING.solid), transform: [{ translateY: left * LANDING.lower }, ...evenly(1 - left * LANDING.smaller)] };
  });
}

/** What landed so goes faster than it came; on a view round the one that lands, whose light it would write over. */
export const Leaves = FadeOut.duration(Motion.duration.tap);

/** 1 open and 0 shut, in `Leaves`' time either way, turning back from wherever it stands. A sheet and the key that opens it each keep one and stay in step. */
export function useOpenness(open: boolean, onShut?: (there: false) => void) {
  const reduceMotion = usePrefersReducedMotion();
  const openness = useOwnedValue(0);
  useEffect(() => {
    openness.set(
      withTiming(open ? 1 : 0, { duration: reduceMotion ? 0 : Motion.duration.tap, reduceMotion: ReduceMotion.Never }, (finished) => {
        if (finished && !open && onShut) scheduleOnRN(onShut, false);
      })
    );
  }, [open, reduceMotion, openness, onShut]);
  return openness;
}

/** `Leaves` for what may be asked back before it has gone: it stays mounted while it fades, and comes back from the light it had. */
export function useLeaving(open: boolean) {
  const [there, setThere] = useState(open);
  if (open && !there) setThere(true);
  const light = useOpenness(open, setThere);
  return { there: open || there, style: useAnimatedStyle(() => ({ opacity: light.get() })) };
}
