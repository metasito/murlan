import { useEffect, useRef } from "react";
import { cancelAnimation, ReduceMotion, useAnimatedStyle, withSequence, withTiming } from "react-native-reanimated";
import { usePrefersReducedMotion } from "@/lib/accessibility";
import { evenly } from "@/lib/evenly";
import { useOwnedValue } from "@/lib/motion";
import { Motion } from "@/lib/theme";

const PULSE = { scale: 1.06, dim: 0.45 };

/** For the words that say why: they beat twice at every refused press, `refused` counting them. */
export function useRefusal(refused: number) {
  const reduceMotion = usePrefersReducedMotion();
  const beat = useOwnedValue(1);
  const dim = useOwnedValue(1);
  const said = useRef(refused);
  useEffect(() => {
    if (said.current === refused) return;
    said.current = refused;
    const [value, to] = reduceMotion ? [dim, PULSE.dim] : [beat, PULSE.scale];
    const leg = { duration: Motion.duration.tap, reduceMotion: ReduceMotion.Never };
    value.set(withSequence(ReduceMotion.Never, withTiming(to, leg), withTiming(1, leg), withTiming(to, leg), withTiming(1, leg)));
    return () => cancelAnimation(value);
  }, [refused, reduceMotion, beat, dim]);
  return useAnimatedStyle(() => ({ opacity: dim.get(), transform: [...evenly(beat.get())] }));
}
