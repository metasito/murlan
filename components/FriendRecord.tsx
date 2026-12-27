import React from "react";
import { StyleSheet, Text, View } from "react-native";
import { EmptyBlock, ErrorBlock, LoadingBlock } from "@/components/StateBlock";
import { a11yGroup, a11yHidden } from "@/lib/a11y";
import { useTranslation } from "@/lib/i18n";
import { queryKey, useApi } from "@/lib/queries";
import { Colors, Font, FontSize, Spacing, Type, TEXT_FIT_MIN_SCALE } from "@/lib/theme";

/** Who placed better in the rounds the viewer and a friend played at one table. */
export function FriendRecord({ friend }: { friend: { id: string; username: string } }) {
  const { t } = useTranslation();
  // Read again at every opening: either of the two may have played since.
  const { data, isError, refetch } = useApi(queryKey("friends/:friendUserId/record", { friendUserId: friend.id }), {
    staleTime: 0,
  });
  const mode2v2 = t("quickmatch.mode2v2Label");

  const failed = isError && (
    <ErrorBlock
      stale={data !== undefined}
      title={t("friendRecord.errorTitle")}
      retry={{ label: t("common.retry"), a11yLabel: t("friendRecord.retryA11yLabel"), onPress: () => void refetch() }}
    />
  );
  if (!data) return failed || <LoadingBlock label={t("friendRecord.loadingA11yLabel")} />;
  if (data.won + data.lost === 0)
    return (
      <>
        {failed}
        <EmptyBlock
          title={t("friendRecord.emptyTitle")}
          body={t("friendRecord.emptyBody", { mode2v2 })}
        />
      </>
    );

  const sides = [
    { key: "you", name: t("gameShared.you"), rounds: data.won, ahead: data.won >= data.lost },
    { key: "friend", name: friend.username, rounds: data.lost, ahead: data.lost >= data.won },
  ];
  return (
    <>
      {failed}
      <Text style={styles.head}>{t("friendRecord.head")}</Text>
      <View
        testID="friend-record"
        style={styles.score}
        {...a11yGroup(sides.map((side) => `${side.name} ${side.rounds}`).join(", "))}
      >
        {sides.map((side) => (
          <View key={side.key} style={styles.side} {...a11yHidden()}>
            <Text style={styles.name} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={TEXT_FIT_MIN_SCALE}>{side.name}</Text>
            <Text style={[styles.rounds, side.ahead && styles.ahead]}>{side.rounds}</Text>
          </View>
        ))}
      </View>
      <Text style={styles.note}>{t("friendRecord.note", { mode2v2 })}</Text>
    </>
  );
}

const styles = StyleSheet.create({
  head: { ...Type.bodyStrong, fontSize: FontSize.md, textAlign: "center" },
  score: { flexDirection: "row", gap: Spacing.sm, paddingVertical: Spacing.sm },
  side: { flex: 1, alignItems: "center", gap: Spacing.xxs },
  name: { ...Type.bodyStrong },
  rounds: {
    fontFamily: Font.title,
    fontSize: FontSize.hero,
    color: Colors.textSecondary,
    fontVariant: ["tabular-nums"],
  },
  ahead: { color: Colors.text },
  note: { ...Type.body, textAlign: "center" },
});
