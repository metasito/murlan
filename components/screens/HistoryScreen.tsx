import React, { useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { router } from "expo-router";
import { HistoryRow } from "@/components/HistoryRow";
import { MenuLayout } from "@/components/MenuLayout";
import { useCardPlace } from "@/components/AskCard";
import { CardTold } from "@/components/CardTold";
import { MenuButton } from "@/components/MenuButton";
import { OneCard } from "@/components/OneCard";
import { useAuth } from "@/context/AuthContext";
import { usePage } from "@/components/pageFrame";
import { Sunk } from "@/components/parts/Track";
import { StripList } from "@/components/parts/Strip";
import { Placing } from "@/components/PlaceMedal";
import { ScreenHeader } from "@/components/ScreenHeader";
import { ErrorBlock, LoadingBlock } from "@/components/StateBlock";
import { a11yGroup, a11yHidden } from "@/lib/a11y";
import { useTranslation } from "@/lib/i18n";
import { positionLabel } from "@/lib/placement";
import { placementDistribution } from "@/lib/profileStats";
import { queryKey, useApi } from "@/lib/queries";
import { Colors, Font, FontSize, Radius, Spacing, TOUCH_TARGET_MIN } from "@/lib/theme";
import type { RoundHistoryDto } from "@/shared/http";

/** How many rounds are drawn at first, and how many more each time their end comes near. */
const DRAWN = 12;
const PLACING = 26;
/** Any table seats more than a podium place, so every place of the first three is a medal here. */
const FULL = 4;

/** How often each place was the player's. */
function Tally({ hands }: { hands: RoundHistoryDto[] }) {
  const { t, tn } = useTranslation();
  return (
    <View style={styles.tally}>
      <Sunk corner={Radius.md} />
      {placementDistribution(hands).map(({ placement, played }) => (
        <View key={placement} style={styles.place} {...a11yGroup(tn("profile.formPlacementRowA11yLabel", hands.length, { position: positionLabel(placement, t), n: played }))}>
          <Placing placement={placement} seats={FULL} size={PLACING} />
          <Text style={styles.times} {...a11yHidden()}>{played}</Text>
        </View>
      ))}
    </View>
  );
}

/** Every round the player still has, newest first. */
export function HistoryScreen() {
  const { t } = useTranslation();
  const historyQuery = useApi(queryKey("stats/history"));
  const history = historyQuery.data ?? [];
  const [drawn, setDrawn] = useState(DRAWN);
  const { lying, h } = usePage();
  const { user } = useAuth();
  const place = useCardPlace();
  const card = historyQuery.isSuccess && history.length === 0 ? place : undefined;
  const tally = history.length > 0 && <Tally hands={history} />;

  return (
    <MenuLayout header={card ? <ScreenHeader bare={card.beside} /> : <ScreenHeader title={t("history.title")} right={lying && tally} />} open scrollable={false} card={card}>
      {card ? (
        <OneCard place={card} name={user?.username}>
          <CardTold heading={t("history.title")} title={t("history.emptyTitle")} body={t("history.emptyBody")}>
            <MenuButton label={t("quickmatch.title")} onPress={() => router.push("/(online)/quickmatch")} />
          </CardTold>
        </OneCard>
      ) : (
      <View style={[styles.page, history.length === 0 && { minHeight: h }]}>
        {!lying && tally}
        {historyQuery.isLoading && <LoadingBlock label={t("history.loadingA11yLabel")} />}
        {historyQuery.isError && (
          <ErrorBlock
            page
            stale={historyQuery.data !== undefined}
            title={t("history.errorTitle")}
            retry={{ label: t("common.retry"), a11yLabel: t("history.retryA11yLabel"), onPress: () => historyQuery.refetch() }}
          />
        )}
        {history.length > 0 && (
          <StripList testID="history-list" h={lying ? h : h - TOUCH_TARGET_MIN - Spacing.sm} count={history.length} onNear={() => setDrawn((n) => Math.min(history.length, n + DRAWN))}>
            {history.slice(0, drawn).map((hand) => <HistoryRow key={hand.id} hand={hand} />)}
          </StripList>
        )}
      </View>
      )}
    </MenuLayout>
  );
}

const styles = StyleSheet.create({
  page: { gap: Spacing.sm, justifyContent: "center" },
  tally: { height: TOUCH_TARGET_MIN, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: Spacing.wide, paddingHorizontal: Spacing.cosy },
  place: { flexDirection: "row", alignItems: "center", gap: Spacing.slim },
  times: { fontFamily: Font.title, fontSize: FontSize.md, color: Colors.text, fontVariant: ["tabular-nums"] },
});
