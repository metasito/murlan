import { useEffect, useRef } from "react";
import { useAnimatedStyle, withSequence, withTiming } from "react-native-reanimated";
import { usePrefersReducedMotion } from "@/lib/accessibility";
import { useOwnedValue } from "@/lib/motion";
import { Motion } from "@/lib/theme";

const FAR = 6;
const LEGS = [FAR, -FAR, FAR, 0];
const leg = { duration: Motion.duration.travel / LEGS.length };

/** No: twice from side to side, each time `why` becomes something else than undefined. */
export function useShake(why: unknown) {
  const reduceMotion = usePrefersReducedMotion();
  const aside = useOwnedValue(0);
  const said = useRef(why);
  useEffect(() => {
    const anew = said.current !== why && why !== undefined;
    said.current = why;
    if (anew && !reduceMotion) aside.set(withSequence(...LEGS.map((to) => withTiming(to, leg))));
  }, [aside, reduceMotion, why]);
  return useAnimatedStyle(() => ({ transform: [{ translateX: aside.get() }] }));
}
