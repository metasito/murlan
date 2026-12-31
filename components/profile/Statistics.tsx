import React from "react";
import { StyleSheet, Text, View } from "react-native";
import { widthAbreast } from "@/components/abreast";
import { router } from "expo-router";
import type { Page } from "@/components/pageFrame";
import { LIP, Slab } from "@/components/parts/Slab";
import { EmptyBlock } from "@/components/StateBlock";
import { SectionLabel } from "@/components/SectionLabel";
import { useTextRoom } from "@/components/textRoom";
import { useFontScale } from "@/lib/device/orientation";
import { a11yGroup, a11yHidden } from "@/lib/a11y";
import { decimal, useTranslation } from "@/lib/i18n";
import { placementColor, positionLabel } from "@/lib/placement";
import { byTable, placementDistribution } from "@/lib/profileStats";
import { Colors, Font, FontSize, Menu, Opacity, Radius, Spacing, Surface, Type, TEXT_FIT_MIN_SCALE } from "@/lib/theme";
import type { RoundHistoryDto, UserStatsDto } from "@/shared/http";

/** A figure's tile. */
export const FIGURE_H = 76;
const ROW_H = 21;
/** The board of places: its name and a row for each of the four. */
const BOARD_H = 5 * ROW_H + 2 * Spacing.sm;
/** How much taller all of it stands on a page with room. */
const TALLER = 1.35;
const KEY_W = 34;
const VALUE_W = 28;
/** A letter of the longest table's name ("2 vs 2"), which every row keeps room for, and an average place. */
const TABLE_LETTER_W = 7.6;
const AVERAGE_W = 24;
/** The line that names how far back the boards go. */
const SPAN_H = 18;
const NONE = "–";

/** Three figures stand side by side on a phone up to this size of letters: past it a word would break inside itself. */
export const ABREAST_UP_TO = 1.4;

/** A figure over what it counts, or with `line` beside it. */
export function Figured({ value, label, line = false }: { value: string; label: string; line?: boolean }) {
  return (
    <View style={[styles.figured, line && styles.inLine]} {...a11yHidden()}>
      <Text numberOfLines={1} adjustsFontSizeToFit={!line} minimumFontScale={TEXT_FIT_MIN_SCALE} style={styles.value}>{value}</Text>
      <Text numberOfLines={2} style={[styles.label, line && styles.besideIt]} adjustsFontSizeToFit minimumFontScale={TEXT_FIT_MIN_SCALE}>{label}</Text>
    </View>
  );
}

/** In the place of the numbers of a player who has none yet. */
export function NoRounds({ room }: { room?: number }) {
  const { t } = useTranslation();
  return (
    <EmptyBlock
      title={t("profile.statsEmptyTitle")}
      body={t("profile.statsEmptyBody")}
      room={room}
      action={{ label: t("quickmatch.title"), onPress: () => router.push("/(online)/quickmatch") }}
    />
  );
}

/** What the player's rounds come to: the figures, and under them where the last rounds ended and at which tables. */
export function Statistics({ page, stats, history }: { page: Page; stats: UserStatsDto; history: RoundHistoryDto[] }) {
  const { t, tn, locale } = useTranslation();
  const { lying, h, across } = page;
  const text = useTextRoom();
  const letters = useFontScale();
  if (stats.roundsPlayed === 0) return <NoRounds />;
  const pairs = t("quickmatch.mode2v2Label");
  const figures = [
    { value: stats.roundsPlayed, label: t("profile.statRoundsPlayed") },
    { value: stats.roundsWon, label: t("profile.statRoundsWon") },
    { value: stats.currentStreak, label: t("profile.statCurrentStreak") },
    { value: stats.bestStreak, label: t("profile.statBestStreak") },
  ];
  // The boards count the rounds the history still has; where the figures over them count more, they say so.
  const spanned = history.length < stats.roundsPlayed;
  const spanH = spanned ? SPAN_H + Spacing.xs : 0;
  const grown = lying && history.length > 0 ? Math.max(1, Math.min(TALLER, (h - LIP) / ((FIGURE_H + Spacing.sm + spanH + BOARD_H) * text))) : 1;
  const columns = lying ? figures.length : 2;
  const w = widthAbreast(across, columns, Spacing.sm);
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
        <View style={styles.spanned}>
        {spanned && <Text style={styles.span}>{tn("profile.formSpan", history.length)}</Text>}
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
            <View style={styles.row}>
              <SectionLabel>{t("profile.formByPlayersLabel")}</SectionLabel>
              <Text style={styles.words} {...a11yHidden()}>{t("profile.formAveragePlacement")}</Text>
            </View>
            {byTable(history).map(({ table, played, won, averagePlacement, share }) => {
              const teams = table === "teams";
              const average = averagePlacement === null ? NONE : decimal(averagePlacement, locale);
              return (
                <View
                  key={table}
                  testID={`form-table-${table}`}
                  style={[styles.row, { minHeight: ROW_H * text * grown }, played === 0 && styles.never]}
                  {...a11yGroup(t("profile.formByPlayersRowA11yLabel", { players: teams ? pairs : tn("history.players", table), played, won, avg: average }))}
                >
                  <Text style={[styles.words, { width: pairs.length * TABLE_LETTER_W * letters }]} {...a11yHidden()}>{teams ? pairs : table}</Text>
                  <View style={styles.track}>
                    <View style={[styles.bar, styles.average, { width: `${Math.round(share * 100)}%` }]} />
                  </View>
                  <Text style={[styles.words, styles.times, { width: AVERAGE_W * letters }]} {...a11yHidden()}>{average}</Text>
                </View>
              );
            })}
          </Slab>
        </View>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  page: { gap: Spacing.sm, justifyContent: "center", paddingBottom: LIP },
  figures: { flexDirection: "row", flexWrap: "wrap", gap: Spacing.sm },
  tile: { alignItems: "center", justifyContent: "center", padding: Spacing.xs },
  figured: { flexShrink: 1, alignItems: "center" },
  inLine: { flexDirection: "row", gap: Spacing.sm },
  besideIt: { flexShrink: 1, textAlign: "left" },
  value: { fontFamily: Font.title, fontSize: FontSize.hero, lineHeight: FontSize.hero, color: Colors.text, fontVariant: ["tabular-nums"] },
  label: { ...Type.body, color: Colors.text, textAlign: "center" },
  spanned: { gap: Spacing.xs },
  span: { ...Type.bodyStrong, lineHeight: SPAN_H, color: Menu.words },
  boards: { gap: Spacing.sm },
  beside: { flexDirection: "row", alignItems: "stretch" },
  board: { paddingHorizontal: Spacing.wide, paddingVertical: Spacing.sm },
  share: { flex: 1 },
  row: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: Spacing.sm },
  words: { ...Type.body, color: Colors.text, flexShrink: 1 },
  never: { opacity: Opacity.disabled },
  times: { textAlign: "right", fontVariant: ["tabular-nums"] },
  average: { backgroundColor: Colors.text },
  track: { flex: 1, height: Spacing.sm, borderRadius: Radius.sm, ...Surface.sunk },
  bar: { height: Spacing.sm, borderRadius: Radius.sm },
});
