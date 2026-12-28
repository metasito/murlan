import type { GestureResponderEvent } from "react-native";
import { ReduceMotion, useAnimatedStyle, withSpring, withTiming } from "react-native-reanimated";
import { notePress } from "@/components/cardLift";
import { usePrefersReducedMotion } from "@/lib/accessibility";
import { useOwnedValue } from "@/lib/motion";
import { Motion } from "@/lib/theme";
import { evenly } from "@/lib/evenly";

/** Says where a key is pressed, as `useSink`'s keys do by themselves. */
export const notePlace = (e?: GestureResponderEvent): void => notePress({ pageX: e?.nativeEvent?.pageX, pageY: e?.nativeEvent?.pageY });

/** Under the finger: down at once, back up with a spring. `travel` is how far down, in points. */
export function useSink(travel: number, shrink = 0, down = false) {
  const reduceMotion = usePrefersReducedMotion();
  const press = useOwnedValue(0);
  const sunk = useAnimatedStyle(() => {
    const at = down ? 1 : press.get();
    return { transform: [{ translateY: at * travel }, ...evenly(1 - at * shrink)] };
  });
  return {
    sunk,
    sink: {
      onPressIn: (e?: GestureResponderEvent) => {
        notePlace(e);
        press.set(reduceMotion ? 1 : withTiming(1, { duration: SINK_MS, reduceMotion: ReduceMotion.Never }));
      },
      onPressOut: () => press.set(reduceMotion ? 0 : withSpring(0, Motion.spring.release)),
    },
  };
}

/** Shorter than any step of the scale: past 80 ms a key reads as following the finger rather than being under it. */
export const SINK_MS = 60;
