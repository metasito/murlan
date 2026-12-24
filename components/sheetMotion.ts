import { FadeInDown, FadeInLeft, FadeInUp, FadeOut } from "react-native-reanimated";
import { Motion } from "@/lib/theme";

/** How everything that opens over a screen arrives: a short way out of the side it belongs to. */
export const SheetIn = {
  below: FadeInDown.duration(Motion.duration.shift),
  left: FadeInLeft.duration(Motion.duration.shift),
  above: FadeInUp.duration(Motion.duration.shift),
};

/** And goes: away, in place. */
export const SheetOut = FadeOut.duration(Motion.duration.tap);
