import React from "react";
import { StyleSheet, Text, View, type StyleProp, type ViewStyle } from "react-native";
import { router } from "expo-router";
import Ionicons from "@expo/vector-icons/Ionicons";
import { ASIDE_GAP, type Page } from "@/components/pageFrame";
import { Panel } from "@/components/Panel";
import { PlaceMedal } from "@/components/PlaceMedal";
import { ScrollPanel } from "@/components/ScrollPanel";
import { EmptyBlock } from "@/components/StateBlock";
import { Strip, StripList } from "@/components/parts/Strip";
import { SectionLabel } from "@/components/SectionLabel";
import { useTextRoom } from "@/components/textRoom";
import { a11yGroup, a11yHidden } from "@/lib/a11y";
import { useTranslation, type TranslationKey } from "@/lib/i18n";
import { placementColor, positionLabel } from "@/lib/placement";
import { byPlayerCount, placementDistribution } from "@/lib/profileStats";
import { relativeTime } from "@/lib/relativeTime";
import { Colors, Font, FontSize, IconSize, PodiumMetal, Radius, Spacing, Surface, Type } from "@/lib/theme";
import type { AchievementStatusDto, RoundHistoryDto, UserStatsDto } from "@/shared/http";

const MEDAL = 36;
const TITLE_H = 28;
/** An entry whose description takes two lines, and on a narrower list three. */
const ROW = { two: 58, three: 76 };
const TWO_LINES_FROM = 330;
const ROW_H = 22;
const KEY_W = 34;
const VALUE_W = 28;
/** The numbers' share of a page that lies down. */
const NUMBERS = 0.42;
/** On a narrower share there is no room to say that there are none yet: the profile itself says it. */
const NONE_FROM = 280;

/** Beside another it scrolls by itself; under it the page does. */
function Board({ lying, style, children }: { lying: boolean; style?: StyleProp<ViewStyle>; children: React.ReactNode }) {
  return lying ? <ScrollPanel style={style} within={styles.board}>{children}</ScrollPanel> : <Panel style={styles.board}>{children}</Panel>;
}

function Numeral({ value, label }: { value: number; label: string }) {
  return (
    <View style={styles.row} {...a11yGroup(`${label}: ${value}`)}>
      <Text style={styles.words} {...a11yHidden()}>{label}</Text>
      <Text style={styles.numeral} {...a11yHidden()}>{value}</Text>
    </View>
  );
}

function Achievement({ achievement: { unlocked, unlockedAt, nameKey, descKey }, h }: { achievement: AchievementStatusDto; h: number }) {
  const { t, tn } = useTranslation();
  const name = t(nameKey as TranslationKey);
  const desc = t(descKey as TranslationKey);
  const since = relativeTime(unlockedAt, t, tn);
  const status = unlocked ? t("profile.achievementUnlockedOn", { time: since }) : t("profile.achievementLockedLabel");
  return (
    <Strip h={h} label={`${name}. ${desc}. ${status}`} style={styles.achievement}>
      {unlocked ? (
        <PlaceMedal metal={PodiumMetal.gold} size={MEDAL}>
          <Ionicons name="trophy-outline" size={IconSize.m} color={PodiumMetal.gold.ink} {...a11yHidden()} />
        </PlaceMedal>
      ) : (
        <View style={styles.locked} {...a11yHidden()}>
          <Ionicons name="lock-closed-outline" size={IconSize.m} color={Colors.textMuted} {...a11yHidden()} />
        </View>
      )}
      <View style={styles.said} {...a11yHidden()}>
        <View style={styles.headed}>
          <Text numberOfLines={1} style={[styles.name, !unlocked && styles.nameLocked]}>{name}</Text>
          {unlocked && <Text numberOfLines={1} style={styles.when}>{since}</Text>}
        </View>
        <Text style={styles.desc}>{desc}</Text>
      </View>
    </Strip>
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

/** What the player has earned, and beside it what their rounds come to. */
export function ProfileNumbers({ page, stats, history, achievements }: { page: Page; stats?: UserStatsDto; history: RoundHistoryDto[]; achievements: AchievementStatusDto[] }) {
  const { t, tn } = useTranslation();
  const { lying, h, across } = page;
  const text = useTextRoom();
  const none = stats?.roundsPlayed === 0;
  const alone = lying && none && across * NUMBERS < NONE_FROM;
  const earnedW = lying && !alone ? across * (1 - NUMBERS) - ASIDE_GAP : across;
  const row = (earnedW >= TWO_LINES_FROM ? ROW.two : ROW.three) * text;
  const unlocked = achievements.filter((a) => a.unlocked);
  return (
    <View style={lying ? [styles.beside, { height: h }] : styles.under}>
      {achievements.length > 0 && (
        <View style={lying && { width: earnedW }}>
          <SectionLabel style={[styles.title, { height: TITLE_H * text }]}>{`${t("profile.achievementsTitle")} · ${unlocked.length}/${achievements.length}`}</SectionLabel>
          <StripList testID="profile-achievements" h={h - TITLE_H * text} count={achievements.length} row={row}>
            {[...unlocked, ...achievements.filter((a) => !a.unlocked)].map((a) => <Achievement key={a.id} achievement={a} h={row} />)}
          </StripList>
        </View>
      )}
      {none && !alone && (
        <View style={lying && [styles.none, { width: across * NUMBERS }]}>
          <NoRounds />
        </View>
      )}
      {stats && stats.roundsPlayed > 0 && (
        <Board lying={lying} style={[styles.numbers, { width: across * NUMBERS }]}>
          <SectionLabel style={styles.title}>{t("profile.statsTitle")}</SectionLabel>
          <View testID="profile-stats">
            <Numeral value={stats.roundsPlayed} label={t("profile.statRoundsPlayed")} />
            <Numeral value={stats.roundsWon} label={t("profile.statRoundsWon")} />
            <Numeral value={stats.currentStreak} label={t("profile.statCurrentStreak")} />
            <Numeral value={stats.bestStreak} label={t("profile.statBestStreak")} />
          </View>
          {history.length > 0 && (
            <>
              <SectionLabel style={styles.part}>{t("profile.formDistributionLabel")}</SectionLabel>
              {placementDistribution(history).map(({ placement, played, share }) => (
                <View key={placement} style={styles.row} {...a11yGroup(tn("profile.formPlacementRowA11yLabel", history.length, { position: positionLabel(placement, t), n: played }))}>
                  <Text style={[styles.words, styles.key]} {...a11yHidden()}>{positionLabel(placement, t)}</Text>
                  <View style={styles.track}>
                    <View style={[styles.bar, { width: `${Math.round(share * 100)}%`, backgroundColor: placementColor(placement) }]} />
                  </View>
                  <Text style={[styles.words, styles.value]} {...a11yHidden()}>{played}</Text>
                </View>
              ))}
              <SectionLabel style={styles.part}>{t("profile.formByPlayersLabel")}</SectionLabel>
              {byPlayerCount(history).map(({ playerCount, played, won, averagePlacement }) => (
                <View
                  key={playerCount}
                  style={styles.row}
                  {...a11yGroup(t("profile.formByPlayersRowA11yLabel", { players: tn("history.players", playerCount), played, won, avg: averagePlacement }))}
                >
                  <Text style={styles.words} {...a11yHidden()}>{tn("history.players", playerCount)}</Text>
                  <Text style={styles.words} {...a11yHidden()}>{t("profile.formAveragePlacement", { n: averagePlacement })}</Text>
                </View>
              ))}
            </>
          )}
        </Board>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  beside: { flexDirection: "row", alignItems: "flex-start", gap: ASIDE_GAP },
  under: { gap: Spacing.md },
  none: { alignSelf: "center" },
  numbers: { maxHeight: "100%" },
  board: { padding: Spacing.wide },
  title: { fontSize: FontSize.lg },
  part: { marginTop: Spacing.slim },
  row: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: Spacing.sm, minHeight: ROW_H },
  words: { ...Type.body, color: Colors.text, flexShrink: 1 },
  numeral: { fontFamily: Font.title, fontSize: FontSize.lg, color: Colors.text, fontVariant: ["tabular-nums"] },
  key: { width: KEY_W },
  value: { width: VALUE_W, textAlign: "right", fontVariant: ["tabular-nums"] },
  track: { flex: 1, height: Spacing.sm, borderRadius: Radius.sm, ...Surface.sunk },
  bar: { height: Spacing.sm, borderRadius: Radius.sm },
  achievement: { gap: Spacing.snug },
  locked: { width: MEDAL, height: MEDAL, borderRadius: Radius.full, ...Surface.sunk, alignItems: "center", justifyContent: "center" },
  said: { flex: 1 },
  headed: { flexDirection: "row", alignItems: "baseline", justifyContent: "space-between", gap: Spacing.sm },
  name: { ...Type.bodyStrong, flexShrink: 1 },
  nameLocked: { color: Colors.textSecondary },
  desc: { ...Type.body, color: Colors.text, lineHeight: FontSize.sm * 1.2 },
  when: { ...Type.caption, color: Colors.textSecondary },
});
