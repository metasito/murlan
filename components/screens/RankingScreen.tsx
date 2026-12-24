// The current season's ladder. Read-only: the rating itself is the content.
// A season can carry up to 50 rows (server/game/ratings.ts), so — like every other
// screen with a back action — the exit sits in a fixed top bar rather than
// only past however much of the board is on screen.
import React, { useState } from "react";
import { View, Text, StyleSheet } from "react-native";
import { router } from "expo-router";
import Ionicons from "@expo/vector-icons/Ionicons";
import { useAuth } from "@/context/AuthContext";
import { MenuLayout, takesSlack } from "@/components/MenuLayout";
import { ScreenHeader } from "@/components/ScreenHeader";
import { MenuCard } from "@/components/MenuCard";
import { PlayerMenu } from "@/components/PlayerMenu";
import { Avatar } from "@/components/Avatar";
import { Portrait } from "@/components/parts/Portrait";
import { PlaceMedal } from "@/components/PlaceMedal";
import { podiumMetal } from "@/lib/placement";
import { SegmentedControl } from "@/components/SegmentedControl";
import { LoadingBlock, ErrorBlock, EmptyBlock } from "@/components/StateBlock";
import { LIST_ROW_MIN_H } from "@/components/HistoryRow";
import { Colors, Enamel, Font, FontSize, IconSize, Radius, Spacing, Surface, TOUCH_TARGET_MIN, Type } from "@/lib/theme";
import { PROVISIONAL_ROUNDS } from "@/lib/game/rating";
import { RatingSummary, useStandingFit } from "@/components/RatingSummary";
import { useTranslation, type TFn } from "@/lib/i18n";
import { a11yGroup, a11yHidden } from "@/lib/a11y";
import type { LeaderboardEntryDto } from "@/shared/http";
import { ladderBoards, queryKey, useApi } from "@/lib/queries";

const RANK_W = 30;
const RATING_MIN_W = 48;

const PODIUM = 3;
const PODIUM_W = 92;
const PODIUM_NARROW = 80;
const PODIUM_GAP = Spacing.sm;
/** Each place on the podium: how many places it stands from where it is read, how large, and how much lower, both in frame widths. */
const STEPS = [
  { aside: 1, size: 1, down: 0 },
  { aside: -1, size: 0.86, down: 0.2 },
  { aside: 0, size: 0.76, down: 0.34 },
];
const MEDAL = 26;
const MEDAL_NARROW = 20;

type Entry = LeaderboardEntryDto;

const spoken = (entry: Entry, self: boolean, t: TFn) =>
  t(self ? "ladder.rowSelfA11yLabel" : "ladder.rowA11yLabel", { rank: entry.rank, name: entry.username, rating: entry.rating });

/** The first three, framed: first in the middle and highest, second to its left, third to its right and lowest. */
function Podium({ entries, selfId, w }: { entries: Entry[]; selfId?: string; w: number }) {
  const { t } = useTranslation();
  return (
    <View style={styles.podium}>
      {entries.map((entry, i) => {
        const self = entry.userId === selfId;
        const metal = podiumMetal(entry.rank);
        const wide = w * STEPS[i].size;
        const portrait = (
          <View style={styles.framed}>
            <Portrait name={entry.username} w={wide} />
            <View style={styles.podiumName}>
              <Text style={styles.nameUnder} numberOfLines={1} {...a11yHidden()}>{entry.username}</Text>
              {!self && <Ionicons name="ellipsis-horizontal-outline" size={IconSize.s} color={Colors.textMuted} {...a11yHidden()} />}
            </View>
          </View>
        );
        return (
          <View key={entry.userId} style={{ width: w, left: entries.length > 1 ? STEPS[i].aside * (w + PODIUM_GAP) : 0, marginTop: w * STEPS[i].down }}>
            {self ? portrait : <PlayerMenu player={{ id: entry.userId, username: entry.username }} opener={portrait} />}
            <View style={styles.podiumPlace} {...a11yGroup(spoken(entry, self, t))}>
              {metal && <PlaceMedal metal={metal} size={w < PODIUM_W ? MEDAL_NARROW : MEDAL}>{String(entry.rank)}</PlaceMedal>}
              <Text style={[styles.podiumRating, w < PODIUM_W && styles.podiumRatingNarrow, self && styles.nameSelf]} numberOfLines={1} {...a11yHidden()}>{entry.rating}</Text>
            </View>
          </View>
        );
      })}
    </View>
  );
}

export function RankingScreen() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const [scope, setScope] = useState<keyof typeof ladderBoards>("global");
  const boardQuery = useApi(ladderBoards[scope]);
  const meQuery = useApi(queryKey("ratings/me"));

  const board = boardQuery.data ?? [];
  const me = meQuery.data;
  const friendsAlone = boardQuery.isSuccess && scope === "friends" && board.length <= 1;
  const { isLandscape, narrow } = useStandingFit();
  const podium = board.slice(0, PODIUM);
  const rest = board.slice(PODIUM);

  const standing = (
    <View style={isLandscape ? (narrow ? styles.asideNarrow : styles.aside) : styles.body}>
      <View testID={`ladder-rows-${scope}`}>{podium.length > 0 && <Podium entries={podium} selfId={user?.id} w={narrow && isLandscape ? PODIUM_NARROW : PODIUM_W} />}</View>
      <View style={styles.scope}>
        <SegmentedControl
          testID="ladder-scope"
          segments={[
            { key: "global", label: t("ladder.scopeGlobal") },
            { key: "friends", label: t("ladder.scopeFriends") },
          ]}
          selected={scope}
          onSelect={setScope}
        />
      </View>
      {meQuery.isLoading && <LoadingBlock label={t("ladder.meLoadingA11yLabel")} />}
      {meQuery.isError && (
        <ErrorBlock
          stale={me !== undefined}
          title={t("ladder.meErrorTitle")}
          retry={{ label: t("common.retry"), a11yLabel: t("ladder.meRetryA11yLabel"), onPress: () => meQuery.refetch() }}
        />
      )}
      {me && (
        <MenuCard padding="sm" contentStyle={styles.self}>
          <RatingSummary rating={me} inLine style={styles.selfRating} />
        </MenuCard>
      )}
    </View>
  );

  return (
    <MenuLayout scrollable centered={false}>
      <ScreenHeader title={t("ladder.title")} />

      <View style={isLandscape ? styles.bodyLandscape : styles.body}>
        {standing}

        <MenuCard padding="sm" width={isLandscape ? "auto" : "100%"} style={isLandscape ? styles.boardCardLandscape : styles.boardCard}>
          <View testID="ladder-board">
            {boardQuery.isLoading && <LoadingBlock label={t("ladder.loadingA11yLabel")} />}

            {boardQuery.isError && (
              <ErrorBlock
                stale={boardQuery.data !== undefined}
                title={t("ladder.errorTitle")}
                retry={{ label: t("ladder.errorRetry"), a11yLabel: t("ladder.errorRetry"), onPress: () => boardQuery.refetch() }}
              />
            )}

            {boardQuery.isSuccess && scope === "global" && board.length === 0 && (
              <EmptyBlock
                title={t("ladder.emptyTitle")}
                body={t("ladder.emptyBody", { n: PROVISIONAL_ROUNDS, playOnline: t("quickmatch.title") })}
                action={{ label: t("quickmatch.title"), onPress: () => router.push("/(online)/quickmatch") }}
              />
            )}

            {rest.map((entry) => {
              const self = entry.userId === user?.id;
              return (
                <View key={entry.userId} style={[styles.row, self && styles.rowSelf]}>
                  <View style={styles.rowText} {...a11yGroup(spoken(entry, self, t))}>
                    <Text style={[styles.rank, self && styles.onIvory]} {...a11yHidden()}>{entry.rank}</Text>
                    <Avatar name={entry.username} size="lg" />
                    <Text style={[styles.name, self && styles.onIvory]} numberOfLines={1} {...a11yHidden()}>
                      {entry.username}
                    </Text>
                    <Text style={[styles.rating, self && styles.onIvory]} {...a11yHidden()}>{entry.rating}</Text>
                  </View>
                  {/* The menu's own width held open on the viewer's row, so every rating shares one edge. */}
                  {self ? <View style={styles.menuSlot} /> : <PlayerMenu player={{ id: entry.userId, username: entry.username }} />}
                </View>
              );
            })}

            {friendsAlone && (
              <EmptyBlock
                title={t("ladder.friendsEmptyTitle")}
                body={t("ladder.friendsEmptyBody")}
                action={{ label: t("ladder.friendsEmptyAction"), onPress: () => router.push("/(online)/friends") }}
              />
            )}
          </View>
          <Text style={styles.note}>
            {t("ladder.rankedOnlyNote", { playOnline: t("quickmatch.title"), mode2v2: t("quickmatch.mode2v2Label") })}
          </Text>
        </MenuCard>
      </View>
    </MenuLayout>
  );
}

const styles = StyleSheet.create({
  body: takesSlack,
  bodyLandscape: { ...takesSlack, flexDirection: "row", gap: Spacing.lg },
  aside: { width: PODIUM * PODIUM_W + (PODIUM - 1) * PODIUM_GAP },
  asideNarrow: { width: PODIUM * PODIUM_NARROW + (PODIUM - 1) * PODIUM_GAP },
  podium: { flexDirection: "row", alignItems: "flex-start", justifyContent: "center", gap: PODIUM_GAP, marginBottom: Spacing.sm },
  framed: { alignItems: "center" },
  podiumName: { flexDirection: "row", alignItems: "center", gap: Spacing.xs, marginTop: Spacing.xs, maxWidth: "100%" },
  podiumPlace: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: Spacing.slim },
  self: { flexDirection: "row", paddingHorizontal: Spacing.xs },
  selfRating: { flex: 1 },
  scope: { marginBottom: Spacing.sm },
  boardCard: { marginBottom: Spacing.sm },
  boardCardLandscape: { ...takesSlack, marginBottom: Spacing.sm, flexShrink: 1, flexBasis: 0 },
  row: {
    flexDirection: "row",
    alignItems: "center",
    minHeight: LIST_ROW_MIN_H,
    paddingLeft: Spacing.xs,
    borderRadius: Radius.md,
  },
  rowSelf: Surface.ivory,
  onIvory: { color: Enamel.ivory.ink },
  rowText: { flex: 1, flexDirection: "row", alignItems: "center", gap: Spacing.snug },
  rank: {
    fontFamily: Font.title,
    fontSize: FontSize.lg,
    color: Colors.textMuted,
    width: RANK_W,
    textAlign: "center",
    fontVariant: ["tabular-nums"],
  },
  name: { ...Type.bodyStrong, fontSize: FontSize.md, flex: 1 },
  nameUnder: { ...Type.bodyStrong, fontSize: FontSize.md, flexShrink: 1 },
  nameSelf: { color: Colors.accentTextBright },
  rating: {
    fontFamily: Font.title,
    fontSize: FontSize.xl,
    color: Colors.text,
    minWidth: RATING_MIN_W,
    textAlign: "right",
    fontVariant: ["tabular-nums"],
  },
  podiumRating: { fontFamily: Font.title, fontSize: FontSize.xl, color: Colors.text, fontVariant: ["tabular-nums"] },
  podiumRatingNarrow: { fontSize: FontSize.lg },
  menuSlot: { width: TOUCH_TARGET_MIN },
  note: { ...Type.caption, textAlign: "center", padding: Spacing.sm },
});
