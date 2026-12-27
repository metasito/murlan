import React from "react";
import { View, type ViewProps, type ViewStyle } from "react-native";

const DOWN = 180;

/**
 * A box filled with `colors`, one after another towards `angle` as CSS counts it. The screen's own hardware fills it: a gradient
 * that a library paints is a bitmap of its whole box, made on the thread that draws every frame.
 */
export function Gradient({ colors, locations, angle = DOWN, style, ...rest }: ViewProps & { colors: readonly string[]; /** Where each stands, 0 to 1; evenly spread without. */ locations?: readonly number[]; angle?: number }) {
  const stops = colors.map((colour, i) => (locations ? `${colour} ${locations[i] * 100}%` : colour));
  return <View {...rest} style={[style, { backgroundImage: `linear-gradient(${angle}deg, ${stops.join(", ")})` } as ViewStyle]} />;
}
