import React from "react";
import { StyleSheet, Text, View } from "react-native";
import { router } from "expo-router";
import type { Page } from "@/components/pageFrame";
import { Slab } from "@/components/parts/Slab";
import { EmptyBlock } from "@/components/StateBlock";
import { SectionLabel } from "@/components/SectionLabel";
import { useTextRoom } from "@/components/textRoom";
import { useFontScale } from "@/lib/device/orientation";
import { a11yGroup, a11yHidden } from "@/lib/a11y";
import { useTranslation } from "@/lib/i18n";
import { placementColor, positionLabel } from "@/lib/placement";
import { byPlayerCount, placementDistribution } from "@/lib/profileStats";
import { Colors, Font, FontSize, Radius, Spacing, Surface, Type } from "@/lib/theme";
import type { RoundHistoryDto, UserStatsDto } from "@/shared/http";

/** A figure's tile. */
export const FIGURE_H = 76;
const ROW_H = 22;
/** The board of places: its name and a row for each of the four. */
const BOARD_H = 5 * ROW_H + 2 * Spacing.sm;
/** How much taller all of it stands on a page with room. */
const TALLER = 1.35;
const KEY_W = 34;
const VALUE_W = 28;

/** Three stand side by side on a phone: past this a word breaks inside itself. */
export const FIGURE_LARGER = { value: 1.4, label: 1.4 };

/** A figure over what it counts. */
export function Figured({ value, label }: { value: string; label: string }) {
  return (
    <View style={styles.figured} {...a11yHidden()}>
      <Text numberOfLines={1} adjustsFontSizeToFit maxFontSizeMultiplier={FIGURE_LARGER.value} style={styles.value}>{value}</Text>
      <Text numberOfLines={2} maxFontSizeMultiplier={FIGURE_LARGER.label} style={styles.label}>{label}</Text>
    </View>
  );
}

/** In the place of the numbers of a player who has none yet. */
export function NoRounds() {
  const { t } = useTranslation();
  return (
    <EmptyBlock
      title={t("profile.statsEmptyTitle")}
      body={t("profile.statsEmptyBody")}
      action={{ label: t("quickmatch.title"), onPress: () => router.push("/(online)/quickmatch") }}
    />
  );
}

/** What the player's rounds come to: the figures, and under them where the last rounds ended and at which tables. */
export function Statistics({ page, stats, history }: { page: Page; stats: UserStatsDto; history: RoundHistoryDto[] }) {
  const { t, tn } = useTranslation();
  const { lying, h, across } = page;
  const text = useTextRoom();
  const letters = useFontScale();
  if (stats.roundsPlayed === 0) return <NoRounds />;
  const figures = [
    { value: stats.roundsPlayed, label: t("profile.statRoundsPlayed") },
    { value: stats.roundsWon, label: t("profile.statRoundsWon") },
    { value: stats.currentStreak, label: t("profile.statCurrentStreak") },
    { value: stats.bestStreak, label: t("profile.statBestStreak") },
  ];
  const grown = lying && history.length > 0 ? Math.max(1, Math.min(TALLER, h / ((FIGURE_H + Spacing.sm + BOARD_H) * text))) : 1;
  const columns = lying ? figures.length : 2;
  const w = (across - (columns - 1) * Spacing.sm) / columns;
  return (
    <View style={[styles.page, lying && { minHeight: h }]}>
      <View testID="profile-stats" style={styles.figures}>
        {figures.map(({ value, label }) => (
          <View key={label} style={{ width: w }} {...a11yGroup(`${label}: ${value}`)}>
            <Slab style={[styles.tile, { minHeight: FIGURE_H * text * grown }]}>
              <Figured value={String(value)} label={label} />
            </Slab>
          </View>
        ))}
      </View>
      {history.length > 0 && (
        <View style={[styles.boards, lying && styles.beside]}>
          <Slab style={[styles.board, lying && styles.share]}>
            <SectionLabel>{t("profile.formDistributionLabel")}</SectionLabel>
            {placementDistribution(history).map(({ placement, played, share }) => (
              <View key={placement} style={[styles.row, { minHeight: ROW_H * text * grown }]} {...a11yGroup(tn("profile.formPlacementRowA11yLabel", history.length, { position: positionLabel(placement, t), n: played }))}>
                <Text style={[styles.words, { width: KEY_W * letters }]} {...a11yHidden()}>{positionLabel(placement, t)}</Text>
                <View style={styles.track}>
                  <View style={[styles.bar, { width: `${Math.round(share * 100)}%`, backgroundColor: placementColor(placement) }]} />
                </View>
                <Text style={[styles.words, styles.times, { width: VALUE_W * letters }]} {...a11yHidden()}>{played}</Text>
              </View>
            ))}
          </Slab>
          <Slab style={[styles.board, lying && styles.share]}>
            <SectionLabel>{t("profile.formByPlayersLabel")}</SectionLabel>
            {byPlayerCount(history).map(({ playerCount, played, won, averagePlacement }) => (
              <View
                key={playerCount}
                style={[styles.row, { minHeight: ROW_H * text * grown }]}
                {...a11yGroup(t("profile.formByPlayersRowA11yLabel", { players: tn("history.players", playerCount), played, won, avg: averagePlacement }))}
              >
                <Text style={styles.words} {...a11yHidden()}>{tn("history.players", playerCount)}</Text>
                <Text style={styles.words} {...a11yHidden()}>{t("profile.formAveragePlacement", { n: averagePlacement })}</Text>
              </View>
            ))}
          </Slab>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  page: { gap: Spacing.sm, justifyContent: "center" },
  figures: { flexDirection: "row", flexWrap: "wrap", gap: Spacing.sm },
  tile: { alignItems: "center", justifyContent: "center", paddingHorizontal: Spacing.xs, paddingVertical: Spacing.sm },
  figured: { flexShrink: 1, alignItems: "center" },
  value: { fontFamily: Font.title, fontSize: FontSize.hero, lineHeight: FontSize.hero, color: Colors.text, fontVariant: ["tabular-nums"] },
  label: { ...Type.body, color: Colors.text, textAlign: "center" },
  boards: { gap: Spacing.sm },
  beside: { flexDirection: "row", alignItems: "stretch" },
  board: { paddingHorizontal: Spacing.wide, paddingVertical: Spacing.sm },
  share: { flex: 1 },
  row: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: Spacing.sm },
  words: { ...Type.body, color: Colors.text, flexShrink: 1 },
  times: { textAlign: "right", fontVariant: ["tabular-nums"] },
  track: { flex: 1, height: Spacing.sm, borderRadius: Radius.sm, ...Surface.sunk },
  bar: { height: Spacing.sm, borderRadius: Radius.sm },
});
