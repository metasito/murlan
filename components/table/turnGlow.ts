import type { ViewStyle } from "react-native";
import type { TableFeltId } from "@/lib/cosmetics";
import { FeltGradients, over, TableLook, withAlpha } from "@/lib/theme";

/** `warm` is how much of the middle is lamp white and not cloth, `strength` its opacity, `narrow` how fast it falls. */
const GLOWS = {
  seat: { warm: 0.42, strength: 0.72, narrow: 4.5 },
  hand: { warm: 0.55, strength: 0.9, narrow: 2.6 },
};
const STOPS = 16;

/** The light on a cloth that says whose turn it is, at a seat or under the viewer's hand: a bell, brought to nothing at its box's edge, so no ring shows where it ends. */
export function turnGlow(cloth: TableFeltId, at: keyof typeof GLOWS): ViewStyle {
  const { warm, strength, narrow } = GLOWS[at];
  const [lit] = FeltGradients[cloth];
  const stops = Array.from({ length: STOPS + 1 }, (_, i) => {
    const t = i / STOPS;
    const fall = Math.exp(-narrow * t * t) * (1 - t * t);
    return `${withAlpha(over(lit, TableLook.lamp, warm * fall), strength * fall)} ${100 * t}%`;
  });
  return { backgroundImage: `radial-gradient(closest-side, ${stops.join(", ")})` } as ViewStyle;
}
