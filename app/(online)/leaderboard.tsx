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
import { MenuButton } from "@/components/MenuButton";
import { PlayerMenu } from "@/components/PlayerMenu";
import { Avatar } from "@/components/Avatar";
import { SegmentedControl } from "@/components/SegmentedControl";
import { LoadingBlock, ErrorBlock, EmptyBlock } from "@/components/StateBlock";
import { ListDivider, LIST_ROW_MIN_H } from "@/components/HistoryRow";
import { Colors, FontSize, Radius, Spacing, TOUCH_TARGET_MIN, Type } from "@/lib/theme";
import { PROVISIONAL_ROUNDS } from "@/lib/game/rating";
import { RatingSummary } from "@/components/RatingSummary";
import { useTranslation } from "@/lib/i18n";
import { a11yGroup, a11yHidden } from "@/lib/a11y";
import { ladderBoards, queryKey, useApi } from "@/lib/queries";
import { useIsLandscape } from "@/lib/device/orientation";

/** Gold, silver and bronze for the top three; everyone else takes the plain ink. */
const RANK_COLORS = [Colors.podiumGold, Colors.podiumSilver, Colors.podiumBronze];

const RANK_W = 28;
const RATING_MIN_W = 52;
const ASIDE_W = 260;

export default function LeaderboardScreen() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const [scope, setScope] = useState<keyof typeof ladderBoards>("global");
  const boardQuery = useApi(ladderBoards[scope]);
  const meQuery = useApi(queryKey("ratings/me"));

  const board = boardQuery.data ?? [];
  const me = meQuery.data;
  const friendsAlone = boardQuery.isSuccess && scope === "friends" && board.length <= 1;
  const isLandscape = useIsLandscape();

  const standing = (
    <View style={isLandscape ? styles.asideLandscape : undefined}>
      {meQuery.isLoading && <LoadingBlock label={t("ladder.meLoadingA11yLabel")} />}
      {meQuery.isError && (
        <ErrorBlock
          stale={me !== undefined}
          title={t("ladder.meErrorTitle")}
          retry={{ label: t("common.retry"), a11yLabel: t("ladder.meRetryA11yLabel"), onPress: () => meQuery.refetch() }}
        />
      )}
      {me && <RatingSummary rating={me} style={styles.selfBlock} />}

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
      {isLandscape && <Text style={styles.note}>{t("ladder.rankedOnlyNote")}</Text>}
    </View>
  );

  return (
    <MenuLayout scrollable centered={false}>
      <ScreenHeader title={t("ladder.title")} />

      <View style={isLandscape ? styles.bodyLandscape : styles.body}>
        {standing}

        {/* The board is the screen's elastic part: the rating above it and the
            note below keep their own heights, so a taller window shows more of
            the ladder rather than more backdrop under it. */}
        <MenuCard grow padding="sm" width={isLandscape ? "auto" : "100%"} style={styles.boardCard}>
          <View style={[styles.board, board.length === 0 && styles.boardCentred]}>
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
                icon="trophy-outline"
                title={t("ladder.emptyTitle")}
                body={t("ladder.emptyBody", { n: PROVISIONAL_ROUNDS })}
              />
            )}

            {board.length > 0 && (
              <View testID={`ladder-rows-${scope}`}>
                {board.map((entry, i) => {
                  const self = entry.userId === user?.id;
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
                          <Text
                            style={[styles.rank, { color: RANK_COLORS[entry.rank - 1] ?? Colors.textMuted }]}
                            {...a11yHidden()}
                          >
                            {entry.rank}
                          </Text>
                          <Avatar name={entry.username} ring={entry.rank <= RANK_COLORS.length} />
                          <Text style={[styles.name, self && styles.nameSelf]} numberOfLines={1} {...a11yHidden()}>
                            {entry.username}
                          </Text>
                          <Text style={styles.rating} {...a11yHidden()}>{entry.rating}</Text>
                        </View>
                        {/* The menu's own width held open on the viewer's row, so every rating shares one edge. */}
                        {self ? (
                          <View style={styles.menuSlot} />
                        ) : (
                          <PlayerMenu player={{ id: entry.userId, username: entry.username }} />
                        )}
                      </View>
                    </React.Fragment>
                  );
                })}
              </View>
            )}

            {friendsAlone && (
              <>
                <EmptyBlock
                  icon="people-outline"
                  title={t("ladder.friendsEmptyTitle")}
                  body={t("ladder.friendsEmptyBody")}
                />
                <MenuButton
                  label={t("ladder.friendsEmptyAction")}
                  variant="secondary"
                  size="sm"
                  fullWidth={false}
                  style={styles.friendsAction}
                  onPress={() => router.push("/(online)/friends")}
                />
              </>
            )}
          </View>
        </MenuCard>
      </View>

      {!isLandscape && <Text style={styles.note}>{t("ladder.rankedOnlyNote")}</Text>}
    </MenuLayout>
  );
}

const styles = StyleSheet.create({
  body: takesSlack,
  // Side by side on a short window: stacked, the standing alone takes the
  // first screenful and the board starts below the fold.
  bodyLandscape: { ...takesSlack, flexDirection: "row", alignItems: "flex-start", gap: Spacing.lg },
  asideLandscape: { width: ASIDE_W },
  selfBlock: { paddingTop: Spacing.md },
  scope: { marginBottom: Spacing.md },
  boardCard: { marginBottom: Spacing.sm, flexShrink: 1 },
  board: { ...takesSlack, paddingHorizontal: Spacing.xs },
  boardCentred: { justifyContent: "center" },
  row: {
    flexDirection: "row",
    alignItems: "center",
    minHeight: LIST_ROW_MIN_H,
    paddingLeft: Spacing.xs,
    borderRadius: Radius.md,
  },
  rowSelf: { backgroundColor: Colors.goldMuted },
  rowText: { flex: 1, flexDirection: "row", alignItems: "center", gap: Spacing.cosy },
  rank: {
    fontFamily: "Rajdhani_700Bold",
    fontSize: FontSize.lg,
    width: RANK_W,
    textAlign: "center",
    fontVariant: ["tabular-nums"],
  },
  name: { ...Type.bodyStrong, fontSize: FontSize.md, flex: 1 },
  nameSelf: { color: Colors.goldLight },
  rating: {
    fontFamily: "Rajdhani_700Bold",
    fontSize: FontSize.lg,
    color: Colors.gold,
    minWidth: RATING_MIN_W,
    textAlign: "right",
    fontVariant: ["tabular-nums"],
  },
  menuSlot: { width: TOUCH_TARGET_MIN },
  friendsAction: { alignSelf: "center" },
  note: { ...Type.caption, textAlign: "center" },
});
