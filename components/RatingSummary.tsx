import React from "react";
import { View, Text, StyleSheet, type StyleProp, type ViewStyle } from "react-native";
import { Colors, Font, FontSize, Spacing, Type } from "@/lib/theme";
import { useTranslation } from "@/lib/i18n";
import { a11yGroup, a11yHidden } from "@/lib/a11y";
import { formatSeason, provisionalLeft } from "@/lib/game/rating";
import type { RatingDto } from "@/shared/http";

/** The rating and its season beside each other, or under each other where the words have no room. */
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
      <View style={styles.words}>
        <Text style={styles.season} {...a11yHidden()}>{season}</Text>
        <Text style={styles.rounds} {...a11yHidden()}>{rounds}</Text>
      </View>
    </View>
  );
}

/** What the words need to stand beside the number. */
const WORDS_MIN = 118;

const styles = StyleSheet.create({
  block: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", columnGap: Spacing.sm, rowGap: Spacing.xxs },
  words: { flexGrow: 1, flexShrink: 1, flexBasis: WORDS_MIN },
  value: {
    fontFamily: Font.title,
    fontSize: FontSize.hero,
    lineHeight: FontSize.hero,
    color: Colors.accentText,
    fontVariant: ["tabular-nums"],
  },
  season: { ...Type.caption, fontFamily: Font.small, color: Colors.text },
  rounds: Type.caption,
});
