import { useEffect } from "react";
import { Easing, FadeInDown, FadeInLeft, FadeInUp, FadeOut, useAnimatedStyle, withTiming } from "react-native-reanimated";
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
