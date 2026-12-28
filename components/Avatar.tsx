// A player in a list or a header, as their jester. The box holds the whole figure, hat included, so it
// takes the room it is seen to take.
import React from "react";
import { View, StyleSheet } from "react-native";
import type { StyleProp, ViewStyle } from "react-native";
import { Colors } from "@/lib/theme";
import { a11yHidden } from "@/lib/a11y";
import { EmptyMedal, Figure, FIGURE_OVER_MEDAL } from "@/components/parts/Figure";

export type AvatarSize = "xs" | "sm" | "md" | "lg" | "xl";

const MEDAL: Record<AvatarSize, number> = { xs: 20, sm: 24, md: 30, lg: 40, xl: 64 };
/** The hats' reach to either side, in medals. */
const BOX_W = 1.36;
/** The medal's own rim, under it, and air to the hat of the next in a list. */
const FOOT = 4;
const RING = 2;

export function Avatar({
  name,
  size = "md",
  ring = false,
  style,
}: {
  /** Absent for a seat still waiting. */
  name?: string;
  size?: AvatarSize;
  /** Marks the signed-in account's own figure. */
  ring?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const medal = MEDAL[size];
  return (
    <View style={[styles.box, { width: Math.round(medal * BOX_W), height: Math.round(medal * (1 + FIGURE_OVER_MEDAL)) + FOOT }, style]} {...a11yHidden()}>
      {name === undefined ? (
        <EmptyMedal size={medal} />
      ) : (
        <Figure name={name} size={medal}>
          {ring && <View style={[styles.ring, { borderRadius: medal }]} />}
        </Figure>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { alignItems: "center", justifyContent: "flex-end", paddingBottom: FOOT, flexShrink: 0 },
  ring: { position: "absolute", top: -RING, bottom: -RING, left: -RING, right: -RING, borderWidth: RING, borderColor: Colors.mark },
});
