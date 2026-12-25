import { useLayoutEffect } from "react";
import { ReduceMotion, withDelay, withSequence, withSpring, withTiming } from "react-native-reanimated";
import { usePrefersReducedMotion } from "@/lib/accessibility";
import { useOwnedValue } from "@/lib/motion";
import { Motion } from "@/lib/theme";

const { flash, shift, tap } = Motion.duration;

/** Where somebody stands in a row. Changing places, their words are gone before they set out and back once they are there, so no name runs through another. */
export function useLane(to: { x: number; y: number }, from?: number) {
  const reduceMotion = usePrefersReducedMotion();
  const x = useOwnedValue(from ?? to.x);
  const y = useOwnedValue(to.y);
  const words = useOwnedValue(1);
  useLayoutEffect(() => {
    if (x.get() === to.x && y.get() === to.y) return;
    if (reduceMotion) {
      x.set(to.x);
      y.set(to.y);
      return;
    }
    words.set(withSequence(withTiming(0, { duration: flash }), withDelay(shift, withTiming(1, { duration: tap }), ReduceMotion.System)));
    x.set(withDelay(flash, withSpring(to.x, Motion.spring.dealt), ReduceMotion.System));
    y.set(withDelay(flash, withSpring(to.y, Motion.spring.dealt), ReduceMotion.System));
  }, [reduceMotion, to.x, to.y, words, x, y]);
  return { x, y, words };
}
