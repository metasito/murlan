import React from "react";
import { View, Text, StyleSheet, type StyleProp, type ViewStyle } from "react-native";
import { Colors, Font, FontSize, Spacing, Type } from "@/lib/theme";
import { useTranslation } from "@/lib/i18n";
import { a11yGroup, a11yHidden } from "@/lib/a11y";
import { formatSeason, provisionalLeft } from "@/lib/game/rating";
import type { RatingDto } from "@/shared/http";
import type { AvatarSize } from "@/components/Avatar";
import { useOrientedWindow } from "@/lib/device/orientation";

const NARROW_WINDOW = 750;

/** The column a rating and its player's figure take beside the rest of a screen lying down, and the figure that leaves the number whole. */
export function useStandingFit(): { isLandscape: boolean; narrow: boolean; asideW: number; figure: AvatarSize } {
  const { width, height } = useOrientedWindow();
  const isLandscape = width > height;
  const narrow = width < NARROW_WINDOW;
  return { isLandscape, narrow, asideW: narrow ? 216 : 262, figure: narrow && isLandscape ? "lg" : "xl" };
}

export function RatingSummary({ rating, style }: { rating: RatingDto; style?: StyleProp<ViewStyle> }) {
  const { t, tn } = useTranslation();
  const season = t("ladder.seasonOfMonth", { month: formatSeason(rating.season, t) });
  const left = provisionalLeft(rating);
  const rounds =
    left === undefined ? t("ladder.roundsLabel", { n: rating.rounds }) : tn("ladder.provisional", left);
  return (
    <View
      style={[styles.block, style]}
      {...a11yGroup(`${t("ladder.ratingLabel")}: ${rating.rating}. ${season}. ${rounds}`)}
    >
      <Text style={styles.value} {...a11yHidden()}>{rating.rating}</Text>
      <Text style={styles.season} {...a11yHidden()}>{season}</Text>
      <Text style={styles.rounds} {...a11yHidden()}>{rounds}</Text>
    </View>
  );
}

/** One step past `FontSize.hero`: the rating is the screen's whole subject wherever it stands. */
const VALUE_SIZE = FontSize.hero + FontSize.sm;

const styles = StyleSheet.create({
  block: { gap: Spacing.xxs },
  value: {
    fontFamily: Font.title,
    fontSize: VALUE_SIZE,
    lineHeight: VALUE_SIZE,
    color: Colors.accentText,
    fontVariant: ["tabular-nums"],
  },
  season: { ...Type.label, color: Colors.text },
  rounds: Type.caption,
});
