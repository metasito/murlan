import React from "react";
import { View, Text, StyleSheet, type StyleProp, type ViewStyle } from "react-native";
import { Colors, Font, FontSize, Spacing, Type } from "@/lib/theme";
import { useTranslation } from "@/lib/i18n";
import { a11yGroup, a11yHidden } from "@/lib/a11y";
import { formatSeason, provisionalLeft } from "@/lib/game/rating";
import type { RatingDto } from "@/shared/http";
import { useOrientedWindow } from "@/lib/device/orientation";

const NARROW_WINDOW = 750;

/** Whether a screen that shows a rating beside a list lies down, and whether it is too narrow for both at full size. */
export function useStandingFit(): { isLandscape: boolean; narrow: boolean } {
  const { width, height } = useOrientedWindow();
  return { isLandscape: width > height, narrow: width < NARROW_WINDOW };
}

export function RatingSummary({ rating, inLine = false, style }: { rating: RatingDto; /** The number and its words beside each other, one row high. */ inLine?: boolean; style?: StyleProp<ViewStyle> }) {
  const { t, tn } = useTranslation();
  const season = t("ladder.seasonOfMonth", { month: formatSeason(rating.season, t) });
  const left = provisionalLeft(rating);
  const rounds =
    left === undefined ? t("ladder.roundsLabel", { n: rating.rounds }) : tn("ladder.provisional", left);
  return (
    <View
      style={[styles.block, inLine && styles.inLine, style]}
      {...a11yGroup(`${t("ladder.ratingLabel")}: ${rating.rating}. ${season}. ${rounds}`)}
    >
      <Text style={[styles.value, inLine && styles.valueInLine]} {...a11yHidden()}>{rating.rating}</Text>
      <View style={inLine && styles.words}>
        <Text style={inLine ? styles.seasonInLine : styles.season} {...a11yHidden()}>{season}</Text>
        <Text style={styles.rounds} {...a11yHidden()}>{rounds}</Text>
      </View>
    </View>
  );
}

/** One step past `FontSize.hero`: the rating is the screen's whole subject wherever it stands. */
const VALUE_SIZE = FontSize.hero + FontSize.sm;

const styles = StyleSheet.create({
  block: { gap: Spacing.xxs },
  inLine: { flexDirection: "row", alignItems: "center", gap: Spacing.sm },
  words: { flex: 1 },
  valueInLine: { fontSize: FontSize.hero, lineHeight: FontSize.hero },
  value: {
    fontFamily: Font.title,
    fontSize: VALUE_SIZE,
    lineHeight: VALUE_SIZE,
    color: Colors.accentText,
    fontVariant: ["tabular-nums"],
  },
  season: { ...Type.label, color: Colors.text },
  seasonInLine: { ...Type.caption, fontFamily: Font.small, color: Colors.text },
  rounds: Type.caption,
});
