import React from "react";
import { StyleSheet, Text } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { a11yHidden } from "@/lib/a11y";
import type { placementMetal } from "@/lib/placement";
import { Font, Shadow } from "@/lib/theme";

const DIAGONAL = { start: { x: 0.15, y: 0 }, end: { x: 0.85, y: 1 } };
/** Shares of the diameter: the bezel, and a place's figure. */
const BEZEL = 0.08;
const FIGURE = 0.5;

/** A podium place on a list, struck in the metal the table's medals are, with the place cut into it. */
export function PlaceMedal({ metal, size, children }: { metal: NonNullable<ReturnType<typeof placementMetal>>; size: number; children: string }) {
  const face = size * (1 - 2 * BEZEL);
  return (
    <LinearGradient {...DIAGONAL} colors={[metal.light, metal.edge]} style={[styles.centre, styles.lift, { width: size, height: size, borderRadius: size / 2 }]} {...a11yHidden()}>
      <LinearGradient
        {...DIAGONAL}
        colors={[metal.mid, metal.light, metal.mid, metal.deep]}
        locations={[0, 0.3, 0.6, 1]}
        style={[styles.centre, { width: face, height: face, borderRadius: face / 2 }]}
      >
        <Text allowFontScaling={false} style={[styles.place, { color: metal.ink, fontSize: size * FIGURE }]}>{children}</Text>
      </LinearGradient>
    </LinearGradient>
  );
}

const styles = StyleSheet.create({
  centre: { alignItems: "center", justifyContent: "center" },
  lift: Shadow.raised,
  place: { fontFamily: Font.title, fontVariant: ["tabular-nums"] },
});
