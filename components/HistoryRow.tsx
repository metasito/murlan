// One finished hand, as both the profile's card and the full history screen
// draw it.
import React from "react";
import { View, Text, StyleSheet, Pressable } from "react-native";
import { router } from "expo-router";
import Ionicons from "@expo/vector-icons/Ionicons";
import { Colors, Font, FontSize, Highlight, Radius, Spacing, Type } from "@/lib/theme";
import { useTranslation } from "@/lib/i18n";
import { relativeTime, relativeTimeLine } from "@/lib/relativeTime";
import { a11yGroup, a11yHidden } from "@/lib/a11y";
import { positionLabelKey } from "@/lib/placement";
import { modeLabel } from "@/lib/modeLabel";
import type { RoundHistoryDto } from "@/shared/http";

/**
 * The menus' one list row: history, ladder and friends stand on this height
 * and this hairline, so a column of rows reads as one list rather than as a
 * stack of separate cards. The room's seats share the hairline but keep their
 * own compact heights, which its no-scroll landscape column is measured against.
 */
export const LIST_ROW_MIN_H = 56;
/** The leading mark of a list row — an avatar's or a placing's — so names start on one line. */
export const LIST_ROW_LEAD = 36;

export function ListDivider() {
  return <View style={styles.divider} {...a11yHidden()} />;
}

const PLAY_ICON = 28;

export function HistoryRow({ hand }: { hand: RoundHistoryDto }) {
  const { t, tn } = useTranslation();

  const labelKey = positionLabelKey(hand.placement);
  const posText = labelKey ? t(labelKey) : `${hand.placement}°`;
  const modeText = modeLabel(hand.gameMode, t, "short");
  const timeText = relativeTime(hand.finishedAt, t, tn);
  const pointsText = t("common.pointsAbbrev", { n: hand.points });
  const playersText = tn("history.players", hand.playerCount);
  const names = hand.participants
    .map((p) => p.name ?? t(p.bot ? "history.botSeat" : "history.unknownSeat"))
    .join(", ");
  const withText = names ? t("history.with", { names }) : "";
  const summary = [
    t("history.rowA11yLabel", {
      position: posText,
      mode: modeText,
      players: playersText,
      points: hand.points,
      time: timeText,
    }),
    withText,
  ]
    .filter(Boolean)
    .join(", ");
  const won = hand.placement === 1;
  const pointsTone = hand.points > 0 ? styles.pointsUp : hand.points < 0 ? styles.pointsDown : undefined;

  const body = (
    <>
      <View style={[styles.posBadge, won && styles.posBadgeWinner]} {...a11yHidden()}>
        <Text style={[styles.posBadgeText, won && styles.posBadgeTextWinner]}>{posText}</Text>
      </View>
      <View style={styles.rowInfo} {...a11yHidden()}>
        <Text style={styles.rowName} numberOfLines={1}>
          {modeText} · {playersText}
        </Text>
        {withText !== "" && (
          <Text style={styles.rowSub} numberOfLines={1}>{withText}</Text>
        )}
      </View>
      <View style={styles.tally} {...a11yHidden()}>
        <Text style={[styles.rowPoints, pointsTone]}>{pointsText}</Text>
        <Text style={styles.rowSub} numberOfLines={1}>{relativeTimeLine(hand.finishedAt, t, tn)}</Text>
      </View>
      {/* Held open on a row with no replay too, so every row's points share one right edge. */}
      <View style={styles.trail} {...a11yHidden()}>
        {hand.replayId !== null && <Ionicons name="play-circle" size={PLAY_ICON} color={Colors.gold} {...a11yHidden()} />}
      </View>
    </>
  );

  // A watchable row is a control, so it carries its label as a button rather
  // than as a group: a group holding a control seals that control inside a
  // leaf on iOS.
  if (hand.replayId === null) {
    return <View style={styles.row} {...a11yGroup(summary)}>{body}</View>;
  }
  return (
    <Pressable
      style={({ pressed }) => [styles.row, pressed && styles.rowPressed]}
      onPress={() =>
        router.push({ pathname: "/(online)/replay", params: { id: hand.replayId! } })
      }
      accessibilityRole="button"
      accessibilityLabel={t("history.watchA11yLabel", { summary })}
    >
      {body}
    </Pressable>
  );
}

const POS_BADGE_BORDER = 1.5;
const POINTS_MIN_W = 48;

const styles = StyleSheet.create({
  divider: { height: StyleSheet.hairlineWidth, backgroundColor: Colors.borderStrong },
  row: {
    flexDirection: "row",
    alignItems: "center",
    minHeight: LIST_ROW_MIN_H,
    paddingVertical: Spacing.sm,
    paddingHorizontal: Spacing.xs,
    gap: Spacing.cosy,
    borderRadius: Radius.md,
  },
  rowPressed: { backgroundColor: Highlight.soft },
  posBadge: {
    width: LIST_ROW_LEAD,
    height: LIST_ROW_LEAD,
    borderRadius: Radius.full,
    borderWidth: POS_BADGE_BORDER,
    borderColor: Colors.borderStrong,
    alignItems: "center",
    justifyContent: "center",
  },
  posBadgeWinner: { borderColor: Colors.gold, backgroundColor: Colors.goldMuted },
  posBadgeText: { fontFamily: Font.rajdhaniBold, fontSize: FontSize.md, color: Colors.textSecondary },
  posBadgeTextWinner: { color: Colors.gold },
  rowInfo: { flex: 1, gap: Spacing.xxs },
  rowName: { ...Type.bodyStrong, fontSize: FontSize.md },
  rowSub: { ...Type.caption },
  tally: { alignItems: "flex-end", minWidth: POINTS_MIN_W, gap: Spacing.xxs },
  rowPoints: {
    fontFamily: Font.rajdhaniBold,
    fontSize: FontSize.lg,
    color: Colors.textSecondary,
    fontVariant: ["tabular-nums"],
  },
  pointsUp: { color: Colors.gold },
  pointsDown: { color: Colors.copper },
  trail: { width: PLAY_ICON, alignItems: "center" },
});
