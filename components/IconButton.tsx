// A control that is only a glyph.
//
// Its box is the touch target rather than its glyph plus hitSlop, because
// react-native-web reads `hitSlop` on nothing but the legacy Touchable — on
// the shipped platform the box is all there is.
import React from "react";
import type { StyleProp, ViewStyle } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import { SlabKey } from "@/components/parts/Slab";
import { Enamel, IconSize, type IconStep } from "@/lib/theme";
import { a11yHidden } from "@/lib/a11y";
import type { TapHaptic } from "@/lib/device/feedback";

/** The slab that shows, inside its 44 pt target. */
export const ICON_PLATE = 36;

/**
 * `name` is a prop, and the icon subset resolver follows a prop back to its
 * call sites — so every caller must pass a literal or a ternary between two
 * literals. A name assembled any other way ships a glyph the subset does not
 * carry, which renders as a blank box with no error (tests/tooling/iconSubset.test.ts).
 */
export function IconButton({
  name,
  label,
  onPress,
  disabled = false,
  size = "m",
  gold = false,
  color = gold ? Enamel.gold.ink : Enamel.slab.ink,
  style,
  testID,
  haptic = "light",
}: {
  name: React.ComponentProps<typeof Ionicons>["name"];
  /** What the control does. The glyph itself is hidden, so this is the only name it has. */
  label: string;
  onPress: () => void;
  disabled?: boolean;
  size?: IconStep;
  /** The one key its row is about. */
  gold?: boolean;
  color?: string;
  style?: StyleProp<ViewStyle>;
  testID?: string;
  haptic?: TapHaptic;
}) {
  return (
    <SlabKey label={label} onPress={onPress} disabled={disabled} feedback={haptic} plate={ICON_PLATE} gold={gold} testID={testID} style={style}>
      <Ionicons name={name} size={IconSize[size]} color={color} {...a11yHidden()} />
    </SlabKey>
  );
}
