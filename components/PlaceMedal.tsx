import React, { type ReactNode } from "react";
import { StyleSheet, Text, View } from "react-native";
import { useFontScale } from "@/lib/device/orientation";
import { LinearGradient } from "expo-linear-gradient";
import { a11yHidden } from "@/lib/a11y";
import { placementMetal, positionLabel } from "@/lib/placement";
import { useTranslation } from "@/lib/i18n";
import { Colors, Font, Shadow, Surface } from "@/lib/theme";

const DIAGONAL = { start: { x: 0.15, y: 0 }, end: { x: 0.85, y: 1 } };
/** Shares of the diameter: the bezel, and a place's figure. */
const BEZEL = 0.08;
const FIGURE = 0.5;
/** The place in a hollow, against the one cut in a medal. */
const HOLLOW_FIGURE = 0.88;

/** A podium place on a list, struck in the metal the table's medals are, with the place, or a glyph, cut into it. */
export function PlaceMedal({ metal, size, children }: { metal: NonNullable<ReturnType<typeof placementMetal>>; size: number; children: ReactNode }) {
  const face = size * (1 - 2 * BEZEL);
  return (
    <LinearGradient {...DIAGONAL} colors={[metal.light, metal.edge]} style={[styles.centre, styles.lift, { width: size, height: size, borderRadius: size / 2 }]} {...a11yHidden()}>
      <LinearGradient
        {...DIAGONAL}
        colors={[metal.mid, metal.light, metal.mid, metal.deep]}
        locations={[0, 0.3, 0.6, 1]}
        style={[styles.centre, { width: face, height: face, borderRadius: face / 2 }]}
      >
        {typeof children === "string" ? <Text allowFontScaling={false} style={[styles.place, { color: metal.ink, fontSize: size * FIGURE }]}>{children}</Text> : children}
      </LinearGradient>
    </LinearGradient>
  );
}

/** Where a hand ended: a medal on the podium, a hollow past it. */
export function Placing({ placement, seats, size: drawn }: { placement: number; seats: number; size: number }) {
  const { t } = useTranslation();
  // The place is cut into its medal, so the two are one size.
  const size = drawn * Math.max(1, useFontScale());
  const metal = placementMetal(placement, seats);
  const words = positionLabel(placement, t);
  if (metal) return <PlaceMedal metal={metal} size={size}>{words}</PlaceMedal>;
  return (
    <View style={[styles.centre, styles.hollow, { width: size, height: size, borderRadius: size / 2 }]} {...a11yHidden()}>
      <Text allowFontScaling={false} style={[styles.place, styles.quiet, { fontSize: size * FIGURE * HOLLOW_FIGURE }]}>{words}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  centre: { alignItems: "center", justifyContent: "center" },
  lift: Shadow.raised,
  hollow: Surface.sunk,
  quiet: { color: Colors.textSecondary },
  place: { fontFamily: Font.title, fontVariant: ["tabular-nums"] },
});
