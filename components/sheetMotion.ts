import { Easing, FadeOut, FadeInDown, FadeInLeft, FadeInUp, Keyframe } from "react-native-reanimated";
import { Motion } from "@/lib/theme";

/** How everything that opens over a screen arrives: a short way out of the side it belongs to. */
export const SheetIn = {
  below: FadeInDown.duration(Motion.duration.shift),
  left: FadeInLeft.duration(Motion.duration.shift),
  above: FadeInUp.duration(Motion.duration.shift),
};

/** A dialog lands on the screen: from a little smaller and lower, and solid long before it rests. */
export const Lands = new Keyframe({
  0: { opacity: 0, transform: [{ translateY: 14 }, { scale: 0.94 }] },
  30: { opacity: 1, transform: [{ translateY: 6 }, { scale: 0.974 }], easing: Easing.out(Easing.quad) },
  100: { opacity: 1, transform: [{ translateY: 0 }, { scale: 1 }], easing: Easing.out(Easing.cubic) },
}).duration(Motion.duration.shift);

/** What landed so goes faster than it came. */
export const Leaves = FadeOut.duration(Motion.duration.tap);
