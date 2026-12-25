// The current season's ladder. Read-only: the rating itself is the content.
// A season can carry up to 50 rows (server/game/ratings.ts), so — like every other
// screen with a back action — the exit sits in a fixed top bar rather than
// only past however much of the board is on screen.
import React, { useState } from "react";
import { View, Text, StyleSheet } from "react-native";
import { useLargeRow } from "@/components/textRoom";
import { router } from "expo-router";
import Ionicons from "@expo/vector-icons/Ionicons";
import { useAuth } from "@/context/AuthContext";
import { MenuLayout } from "@/components/MenuLayout";
import { usePage } from "@/components/pageFrame";
import { ScreenHeader } from "@/components/ScreenHeader";
import { Panel } from "@/components/Panel";
import { FRAME_TALL } from "@/components/parts/Frame";
import { nameFit, nameFits, nameWidth } from "@/components/nameFit";
import { PlayerMenu } from "@/components/PlayerMenu";
import { Avatar } from "@/components/Avatar";
import { Portrait } from "@/components/parts/Portrait";
import { PlaceMedal } from "@/components/PlaceMedal";
import { podiumMetal } from "@/lib/placement";
import { Track } from "@/components/parts/Track";
import { FreePlace } from "@/components/rooms/SunkPlace";
import { LoadingBlock, ErrorBlock, EmptyBlock } from "@/components/StateBlock";
import { LIST_ROW_MIN_H } from "@/components/HistoryRow";
import { Colors, Enamel, Font, FontSize, IconSize, Radius, Spacing, Surface, TOUCH_TARGET_MIN, Type } from "@/lib/theme";
import { PROVISIONAL_ROUNDS } from "@/lib/game/rating";
import { RatingSummary } from "@/components/RatingSummary";
import { useTranslation, type TFn } from "@/lib/i18n";
import { a11yGroup, a11yHidden } from "@/lib/a11y";
import type { LeaderboardEntryDto } from "@/shared/http";
import { ladderBoards, queryKey, useApi } from "@/lib/queries";

const RANK_W = 30;
const RATING_MIN_W = 48;

const PODIUM = 3;
/** The widest a place stands, on a window held upright. */
const PODIUM_W = 104;
/** Narrower than this, three do not stand beside each other. */
const STANDS_FROM = 60;
/** What a name has beside its rating at the least. */
const NAME_BESIDE = 88;
/** The sign that a frame opens a menu, where the name leaves it the room. */
const DOTS_W = IconSize.s + Spacing.xs;
/** Of a row, what is not its name's: the place, the portrait and the key. */
const ROW_TAKES = 178;
const PODIUM_GAP = Spacing.sm;
/** Each place on the podium: how many places it stands from where it is read, how large, and how much lower, both in frame widths. */
const STEPS = [
  { aside: 1, size: 1, down: 0 },
  { aside: -1, size: 0.86, down: 0.2 },
  { aside: 0, size: 0.76, down: 0.34 },
];
/** On its frame's lower corner: how large, in frame widths, and how much of it stands out of the frame. */
const MEDAL = { w: 0.34, out: 0.26 };

type Entry = LeaderboardEntryDto;

const spoken = (entry: Entry, self: boolean, t: TFn) =>
  t(self ? "ladder.rowSelfA11yLabel" : "ladder.rowA11yLabel", { rank: entry.rank, name: entry.username, rating: entry.rating });

/**
 * The first three, framed: first in the middle and highest, second to its left, third to its right and lowest.
 * A place nobody has yet is let into the wall with its suit, as at every table.
 */
function Podium({ places, entries, selfId, w, face }: { places: number; entries: Entry[]; selfId?: string; /** A place's own width. */ w: number; /** The first one's frame. */ face: number }) {
  const { t } = useTranslation();
  const at = (i: number) => ({ width: w, left: places > 1 ? STEPS[i].aside * (w + PODIUM_GAP) : 0, marginTop: face * STEPS[i].down });
  return (
    <View style={styles.podium}>
      {Array.from({ length: places }, (_, i) => {
        const entry = entries[i];
        if (!entry)
          return (
            <View key={i} style={[styles.framed, at(i)]}>
              <FreePlace w={face * STEPS[i].size} seat={i} />
            </View>
          );
        const self = entry.userId === selfId;
        const metal = podiumMetal(entry.rank);
        const wide = face * STEPS[i].size;
        const dots = !self && nameFits(entry.username, w - DOTS_W);
        const portrait = (
          <View style={styles.framed}>
            <View>
              <Portrait name={entry.username} w={wide} />
              {metal && (
                <View style={{ position: "absolute", left: -wide * MEDAL.w * MEDAL.out, top: wide * (FRAME_TALL - MEDAL.w * (1 - MEDAL.out)) }}>
                  <PlaceMedal metal={metal} size={wide * MEDAL.w}>{String(entry.rank)}</PlaceMedal>
                </View>
              )}
            </View>
            <View style={styles.podiumName}>
              <Text style={[styles.nameUnder, { fontSize: nameFit(entry.username, dots ? w - DOTS_W : w, FontSize.md) }]} numberOfLines={1} {...a11yHidden()}>{entry.username}</Text>
              {dots && <Ionicons name="ellipsis-horizontal-outline" size={IconSize.s} color={Colors.textMuted} {...a11yHidden()} />}
            </View>
          </View>
        );
        return (
          <View key={entry.userId} style={at(i)}>
            {self ? portrait : <PlayerMenu player={{ id: entry.userId, username: entry.username }} opener={portrait} />}
            <View style={styles.podiumPlace} {...a11yGroup(spoken(entry, self, t))}>
              <Text style={[styles.podiumRating, self && styles.nameSelf]} numberOfLines={1} adjustsFontSizeToFit {...a11yHidden()}>{entry.rating}</Text>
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
  const nobody = boardQuery.isSuccess && scope === "global" && board.length === 0;
  const friendsAlone = boardQuery.isSuccess && scope === "friends" && board.length <= 1;
  // What there is to do about it comes before the player's own rating.
  const alone = nobody || friendsAlone;
  const { w, slab } = usePage("read");
  const large = useLargeRow();
  // Where three names have no room beside each other the first is on the podium, and the others in their rows.
  const stands = Math.min(PODIUM_W, (w - (PODIUM - 1) * PODIUM_GAP) / PODIUM);
  const small = stands < STANDS_FROM;
  const places = small || board.slice(0, PODIUM).some((entry) => !nameFits(entry.username, stands)) ? 1 : PODIUM;
  const podium = board.slice(0, places);
  const rest = board.slice(places);

  const mine = me && (
    <Panel style={styles.self}>
      <RatingSummary rating={me} style={styles.selfRating} />
    </Panel>
  );

  return (
    <MenuLayout
      header={<ScreenHeader title={t("ladder.title")} />}
      head={
        <Track
          views
          testID="ladder-scope"
          options={[
            { value: "global", label: t("ladder.scopeGlobal"), testID: "ladder-scope-global" },
            { value: "friends", label: t("ladder.scopeFriends"), testID: "ladder-scope-friends" },
          ]}
          value={scope}
          onChange={setScope}
        />
      }
      asideRead
      aside={() => (
        <View style={styles.aside}>
          <View testID={`ladder-rows-${scope}`}>
            <Podium places={places} entries={podium} selfId={user?.id} w={places === 1 ? w : stands} face={places === 1 ? Math.min(PODIUM_W, w) : stands} />
          </View>
          {meQuery.isLoading && <LoadingBlock label={t("ladder.meLoadingA11yLabel")} />}
          {meQuery.isError && (
            <ErrorBlock
              stale={me !== undefined}
              title={t("ladder.meErrorTitle")}
              retry={{ label: t("common.retry"), a11yLabel: t("ladder.meRetryA11yLabel"), onPress: () => meQuery.refetch() }}
            />
          )}
          {!small && mine}
        </View>
      )}
    >
          {small && !alone && mine}
          <View testID="ladder-board">
            {boardQuery.isLoading && <LoadingBlock label={t("ladder.loadingA11yLabel")} />}

            {boardQuery.isError && (
              <ErrorBlock
                stale={boardQuery.data !== undefined}
                title={t("ladder.errorTitle")}
                retry={{ label: t("ladder.errorRetry"), a11yLabel: t("ladder.errorRetry"), onPress: () => boardQuery.refetch() }}
              />
            )}

            {nobody && (
              <EmptyBlock
                title={t("ladder.emptyTitle")}
                body={t("ladder.emptyBody", { n: PROVISIONAL_ROUNDS, playOnline: t("quickmatch.title") })}
                action={{ label: t("quickmatch.title"), onPress: () => router.push("/(online)/quickmatch") }}
              />
            )}

            {rest.map((entry) => {
              const self = entry.userId === user?.id;
              const fontSize = nameFit(entry.username, slab - ROW_TAKES, FontSize.md);
              return (
                <View key={entry.userId} style={[styles.row, self && styles.rowSelf]}>
                  <View style={[styles.rowText, large?.row]} {...a11yGroup(spoken(entry, self, t))}>
                    <Text style={[styles.rank, self && styles.onIvory]} {...a11yHidden()}>{entry.rank}</Text>
                    <Avatar name={entry.username} size="lg" />
                    <View style={styles.words}>
                    <Text style={[styles.name, { fontSize, flexBasis: Math.max(NAME_BESIDE, nameWidth(entry.username, fontSize)) }, large?.words, self && styles.onIvory]} numberOfLines={1} {...a11yHidden()}>
                      {entry.username}
                    </Text>
                    <Text style={[styles.rating, self && styles.onIvory]} numberOfLines={1} {...a11yHidden()}>{entry.rating}</Text>
                    </View>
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
          {small && alone && mine}
          <Text style={styles.note}>
            {t("ladder.rankedOnlyNote", { playOnline: t("quickmatch.title"), mode2v2: t("quickmatch.mode2v2Label") })}
          </Text>
    </MenuLayout>
  );
}

const styles = StyleSheet.create({
  aside: { gap: Spacing.sm },
  podium: { flexDirection: "row", alignItems: "flex-start", justifyContent: "center", gap: PODIUM_GAP, paddingTop: Spacing.sm },
  framed: { alignItems: "center" },
  podiumName: { flexDirection: "row", alignItems: "center", gap: Spacing.xs, marginTop: Spacing.xs, maxWidth: "100%" },
  podiumPlace: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: Spacing.slim },
  self: { flexDirection: "row", paddingHorizontal: Spacing.wide, paddingVertical: Spacing.snug },
  selfRating: { flex: 1 },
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
  /** The rating goes under a name it has no room beside. */
  words: { flex: 1, minWidth: 0, flexDirection: "row", flexWrap: "wrap", alignItems: "center", columnGap: Spacing.snug },
  rank: {
    fontFamily: Font.title,
    fontSize: FontSize.lg,
    color: Colors.textMuted,
    width: RANK_W,
    textAlign: "center",
    fontVariant: ["tabular-nums"],
  },
  name: { ...Type.bodyStrong, fontSize: FontSize.md, flexGrow: 1, flexShrink: 1 },
  nameUnder: { ...Type.bodyStrong, fontSize: FontSize.md, flexShrink: 1, minWidth: 0, textAlign: "center" },
  nameSelf: { color: Colors.accentTextBright },
  rating: {
    fontFamily: Font.title,
    fontSize: FontSize.xl,
    color: Colors.text,
    minWidth: RATING_MIN_W,
    textAlign: "right",
    fontVariant: ["tabular-nums"],
  },
  podiumRating: { fontFamily: Font.title, fontSize: FontSize.lg, color: Colors.text, fontVariant: ["tabular-nums"] },
  menuSlot: { width: TOUCH_TARGET_MIN },
  note: { ...Type.caption, textAlign: "center", padding: Spacing.sm },
});
