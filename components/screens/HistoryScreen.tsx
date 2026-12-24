// Every hand the player still has, a page at a time.
//
// Paging is client-side: `round_history` is capped at
// MAX_HISTORY_ROWS_PER_USER per account, and the profile already fetches every
// row for its trend panels, so this screen pages over a list it is holding
// anyway.
import React, { useRef, useState } from "react";
import { View, Text, StyleSheet, type ScrollViewInstance } from "react-native";
import { router } from "expo-router";
import { queryKey, useApi } from "@/lib/queries";
import { MenuLayout } from "@/components/MenuLayout";
import { useAside } from "@/components/pageFrame";
import { ScreenHeader } from "@/components/ScreenHeader";
import { MenuButton } from "@/components/MenuButton";
import { LoadingBlock, ErrorBlock, EmptyBlock } from "@/components/StateBlock";
import { HistoryRow } from "@/components/HistoryRow";
import { Placing } from "@/components/PlaceMedal";
import { FRAME_TALL } from "@/components/parts/Frame";
import { JESTER } from "@/components/parts/figureModel";
import { Portrait } from "@/components/parts/Portrait";
import { useAuth } from "@/context/AuthContext";
import { a11yGroup, a11yHidden } from "@/lib/a11y";
import { positionLabel } from "@/lib/placement";
import { placementDistribution } from "@/lib/profileStats";
import type { RoundHistoryDto } from "@/shared/http";
import { Colors, Font, FontSize, Spacing, Type } from "@/lib/theme";
import { useTranslation } from "@/lib/i18n";

/** Rows per page. Chosen to fill a phone in portrait without spilling. */
const PAGE_SIZE = 10;

const FACE_W = 164;
const PLACING = 34;
/** Under the portrait: the medals and the gap over them. */
const TALLY_H = PLACING + Spacing.wide;
/** Any table seats more than a podium place, so every place of the first three is a medal here. */
const FULL = 4;

/** The player, and how often each place was theirs. */
function Tally({ name, hands, h }: { name?: string; hands: RoundHistoryDto[]; h: number }) {
  const { t, tn } = useTranslation();
  return (
    <View style={styles.tally}>
      <Portrait name={name ?? JESTER} w={Math.min(FACE_W, (h - TALLY_H) / FRAME_TALL)} />
      <View style={styles.places}>
        {placementDistribution(hands).map(({ placement, played }) => (
          <View key={placement} style={styles.place} {...a11yGroup(tn("profile.formPlacementRowA11yLabel", hands.length, { position: positionLabel(placement, t), n: played }))}>
            <Placing placement={placement} seats={FULL} size={PLACING} />
            <Text style={styles.times} {...a11yHidden()}>{played}</Text>
          </View>
        ))}
      </View>
    </View>
  );
}

export function HistoryScreen() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const { lying, h: asideH } = useAside();
  const historyQuery = useApi(queryKey("stats/history"));
  const history = historyQuery.data ?? [];

  const pageCount = Math.max(1, Math.ceil(history.length / PAGE_SIZE));
  const [page, setPage] = useState(0);
  // Clamped rather than stored safely: a refetch can shrink the list under a
  // page the reader is already on, and an out-of-range page renders empty.
  const current = Math.min(page, pageCount - 1);
  const rows = history.slice(current * PAGE_SIZE, (current + 1) * PAGE_SIZE);
  const pageLabel = t("history.pageLabel", { page: current + 1, total: pageCount });

  const scrollRef = useRef<ScrollViewInstance>(null);
  function goTo(next: number) {
    setPage(next);
    scrollRef.current?.scrollTo({ y: 0, animated: false });
  }

  return (
    <MenuLayout scrollRef={scrollRef} header={<ScreenHeader title={t("history.title")} />} aside={lying ? <Tally name={user?.username} hands={history} h={asideH} /> : undefined}>
        <View>
          {historyQuery.isLoading && <LoadingBlock label={t("history.loadingA11yLabel")} />}

          {historyQuery.isError && (
            <ErrorBlock
              stale={historyQuery.data !== undefined}
              title={t("history.errorTitle")}
              retry={{ label: t("common.retry"), a11yLabel: t("history.retryA11yLabel"), onPress: () => historyQuery.refetch() }}
            />
          )}

          {historyQuery.isSuccess && history.length === 0 && (
            <EmptyBlock
              title={t("history.emptyTitle")}
              body={t("history.emptyBody")}
              action={{ label: t("quickmatch.title"), onPress: () => router.push("/(online)/quickmatch") }}
            />
          )}

          {rows.length > 0 && (
            <View>
              {rows.map((h) => (
                <HistoryRow key={h.id} hand={h} />
              ))}
            </View>
          )}

          {/* A single page needs no controls: there is nowhere else to go. */}
          {pageCount > 1 && (
            <View style={styles.pager}>
              <MenuButton
                label={t("history.prev")}
                onPress={() => goTo(current - 1)}
                disabled={current === 0}
                variant="secondary"
                size="sm"
                fullWidth={false}
                accessibilityLabel={t("history.prevA11yLabel")}
              />
              <Text style={styles.pageText} accessibilityRole="text">
                {pageLabel}
              </Text>
              <MenuButton
                label={t("history.next")}
                onPress={() => goTo(current + 1)}
                disabled={current >= pageCount - 1}
                variant="secondary"
                size="sm"
                fullWidth={false}
                accessibilityLabel={t("history.nextA11yLabel")}
              />
            </View>
          )}
        </View>
    </MenuLayout>
  );
}

const styles = StyleSheet.create({
  tally: { alignItems: "center", gap: Spacing.cosy, paddingTop: Spacing.sm },
  places: { flexDirection: "row", justifyContent: "center", gap: Spacing.cosy },
  place: { flexDirection: "row", alignItems: "center", gap: Spacing.xs },
  times: { fontFamily: Font.title, fontSize: FontSize.lg, color: Colors.text, fontVariant: ["tabular-nums"] },
  pager: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: Spacing.sm,
    marginTop: Spacing.sm,
  },
  pageText: { ...Type.label, color: Colors.textSecondary, fontVariant: ["tabular-nums"] },
});
