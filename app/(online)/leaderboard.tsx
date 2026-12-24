// The current season's ladder. Read-only: the rating itself is the content.
// A season can carry up to 50 rows (server/game/ratings.ts), so — like every other
// screen with a back action — the exit sits in a fixed top bar rather than
// only past however much of the board is on screen.
import React, { useState } from "react";
import { View, Text, StyleSheet } from "react-native";
import { router } from "expo-router";
import { useAuth } from "@/context/AuthContext";
import { MenuLayout, takesSlack } from "@/components/MenuLayout";
import { ScreenHeader } from "@/components/ScreenHeader";
import { MenuCard } from "@/components/MenuCard";
import { PlayerMenu } from "@/components/PlayerMenu";
import { Avatar } from "@/components/Avatar";
import { PlaceMedal } from "@/components/PlaceMedal";
import { podiumMetal } from "@/lib/placement";
import { SegmentedControl } from "@/components/SegmentedControl";
import { LoadingBlock, ErrorBlock, EmptyBlock } from "@/components/StateBlock";
import { ListDivider, LIST_ROW_MIN_H } from "@/components/HistoryRow";
import { Colors, Font, FontSize, Radius, Spacing, TOUCH_TARGET_MIN, Type } from "@/lib/theme";
import { PROVISIONAL_ROUNDS } from "@/lib/game/rating";
import { RatingSummary, useStandingFit } from "@/components/RatingSummary";
import { useTranslation } from "@/lib/i18n";
import { a11yGroup, a11yHidden } from "@/lib/a11y";
import { ladderBoards, queryKey, useApi } from "@/lib/queries";

/** The place's column, and the medal the first three wear in it. */
const RANK_W = 30;
const RATING_MIN_W = 48;
/** The empty edge of the menu's target, and of a figure's box, which its neighbours may use. */
const MENU_INSET = 10;
const FIGURE_INSET = 4;

export default function LeaderboardScreen() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const [scope, setScope] = useState<keyof typeof ladderBoards>("global");
  const boardQuery = useApi(ladderBoards[scope]);
  const meQuery = useApi(queryKey("ratings/me"));

  const board = boardQuery.data ?? [];
  const me = meQuery.data;
  const friendsAlone = boardQuery.isSuccess && scope === "friends" && board.length <= 1;
  const { isLandscape, narrow, asideW, figure } = useStandingFit();

  const standing = (
    <View style={isLandscape && { width: asideW }}>
      {meQuery.isLoading && <LoadingBlock label={t("ladder.meLoadingA11yLabel")} />}
      {meQuery.isError && (
        <ErrorBlock
          stale={me !== undefined}
          title={t("ladder.meErrorTitle")}
          retry={{ label: t("common.retry"), a11yLabel: t("ladder.meRetryA11yLabel"), onPress: () => meQuery.refetch() }}
        />
      )}
      {me && (
        <MenuCard contentStyle={styles.self}>
          <Avatar name={user?.username} size={figure} ring />
          <RatingSummary rating={me} style={styles.selfRating} />
        </MenuCard>
      )}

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

            {board.length > 0 && (
              <View testID={`ladder-rows-${scope}`}>
                {board.map((entry, i) => {
                  const self = entry.userId === user?.id;
                  const metal = podiumMetal(entry.rank);
                  return (
                    <React.Fragment key={entry.userId}>
                      {i > 0 && <ListDivider />}
                      <View style={[styles.row, self && styles.rowSelf]}>
                        <View
                          style={styles.rowText}
                          {...a11yGroup(
                            t(self ? "ladder.rowSelfA11yLabel" : "ladder.rowA11yLabel", {
                              rank: entry.rank,
                              name: entry.username,
                              rating: entry.rating,
                            })
                          )}
                        >
                          {metal ? (
                            <PlaceMedal metal={metal} size={RANK_W}>{String(entry.rank)}</PlaceMedal>
                          ) : (
                            <Text style={styles.rank} {...a11yHidden()}>{entry.rank}</Text>
                          )}
                          <Avatar name={entry.username} size="lg" ring={self} style={styles.figure} />
                          <Text style={[styles.name, narrow && styles.nameNarrow, self && styles.nameSelf]} numberOfLines={1} {...a11yHidden()}>
                            {entry.username}
                          </Text>
                          <Text style={[styles.rating, self && styles.nameSelf]} {...a11yHidden()}>{entry.rating}</Text>
                        </View>
                        {/* The menu's own width held open on the viewer's row, so every rating shares one edge. */}
                        {self ? (
                          <View style={styles.menuSlot} />
                        ) : (
                          <View style={styles.menu}>
                            <PlayerMenu player={{ id: entry.userId, username: entry.username }} />
                          </View>
                        )}
                      </View>
                    </React.Fragment>
                  );
                })}
              </View>
            )}

            {friendsAlone && (
              <EmptyBlock
                title={t("ladder.friendsEmptyTitle")}
                body={t("ladder.friendsEmptyBody")}
                action={{ label: t("ladder.friendsEmptyAction"), onPress: () => router.push("/(online)/friends") }}
              />
            )}
          </View>
        </MenuCard>
      </View>

      <Text style={styles.note}>
        {t("ladder.rankedOnlyNote", { playOnline: t("quickmatch.title"), mode2v2: t("quickmatch.mode2v2Label") })}
      </Text>
    </MenuLayout>
  );
}

const styles = StyleSheet.create({
  body: takesSlack,
  // Side by side on a short window: stacked, the standing alone takes the
  // first screenful and the board starts below the fold.
  bodyLandscape: { ...takesSlack, flexDirection: "row", gap: Spacing.lg },
  self: { flexDirection: "row", alignItems: "center", gap: Spacing.md },
  selfRating: { flex: 1 },
  scope: { marginBottom: Spacing.md },
  boardCard: { marginBottom: Spacing.sm },
  boardCardLandscape: { ...takesSlack, marginBottom: Spacing.sm, flexShrink: 1 },
  row: {
    flexDirection: "row",
    alignItems: "center",
    minHeight: LIST_ROW_MIN_H,
    paddingLeft: Spacing.xs,
    borderRadius: Radius.md,
  },
  rowSelf: { backgroundColor: Colors.fillStrong, boxShadow: `inset 0px 0px 0px 1px ${Colors.edge}` },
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
  nameNarrow: { fontSize: FontSize.sm },
  nameSelf: { color: Colors.accentTextBright },
  rating: {
    fontFamily: Font.title,
    fontSize: FontSize.xl,
    color: Colors.text,
    minWidth: RATING_MIN_W,
    textAlign: "right",
    fontVariant: ["tabular-nums"],
  },
  menuSlot: { width: TOUCH_TARGET_MIN - MENU_INSET },
  menu: { marginLeft: -MENU_INSET },
  figure: { marginHorizontal: -FIGURE_INSET },
  note: { ...Type.caption, textAlign: "center" },
});
