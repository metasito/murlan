import React from "react";
import { StyleSheet, Text, View } from "react-native";
import { router } from "expo-router";
import Ionicons from "@expo/vector-icons/Ionicons";
import { usePage } from "@/components/pageFrame";
import { Figure } from "@/components/parts/Figure";
import { figuresAt } from "@/components/parts/figureModel";
import { Strip } from "@/components/parts/Strip";
import { Placing } from "@/components/PlaceMedal";
import { a11yHidden } from "@/lib/a11y";
import { useTranslation } from "@/lib/i18n";
import { modeLabel } from "@/lib/modeLabel";
import { positionLabel } from "@/lib/placement";
import { relativeTime, relativeTimeLine } from "@/lib/relativeTime";
import { Colors, Font, FontSize, IconOversized, Spacing, Type } from "@/lib/theme";
import type { RoundHistoryDto } from "@/shared/http";

const MEDAL = 32;
const FIGURE = 26;
/** What a hat takes over its medal, and one figure of the next. */
const HAT = 7;
const FIGURES_GAP = 9;
const MOST = 3;
const POINTS_W = 44;
/** On a narrower page the names have the figures' room, and the line under them. */
const FIGURES_FROM = 440;

/** One finished round: where it ended, who sat at the table, what it brought, and its replay while that is kept. */
export function HistoryRow({ hand }: { hand: RoundHistoryDto }) {
  const { t, tn } = useTranslation();
  const { participants, placement, playerCount, points, replayId, gameMode, finishedAt } = hand;
  const mode = modeLabel(gameMode, t);
  const players = tn("history.players", playerCount);
  const seats = participants.map(({ name, bot }) => ({ name: name ?? t(bot ? "history.botSeat" : "history.unknownSeat"), type: bot ? ("bot" as const) : ("human" as const) }));
  const names = seats.map(({ name }) => name).join(", ");
  const looks = figuresAt(seats);
  const wide = usePage().across >= FIGURES_FROM;
  const teams = gameMode !== "free_for_all";
  const summary = [
    t("history.rowA11yLabel", { position: positionLabel(placement, t), mode, players, points, time: relativeTime(finishedAt, t, tn) }),
    names && t("history.with", { names }),
  ]
    .filter(Boolean)
    .join(", ");
  const when = relativeTimeLine(finishedAt, t, tn);
  return (
    <Strip
      label={replayId === null ? summary : t("history.watchA11yLabel", { summary })}
      onPress={replayId === null ? undefined : () => router.push({ pathname: "/(online)/replay", params: { id: replayId } })}
    >
      <Placing placement={placement} seats={playerCount} size={MEDAL} />
      {wide && <View style={styles.figures} {...a11yHidden()}>
        {seats.slice(0, MOST).map(({ name }, i) => <Figure key={i} name={name} look={looks[i]} size={FIGURE} />)}
      </View>}
      <View style={styles.words} {...a11yHidden()}>
        <Text numberOfLines={wide || teams ? 1 : 2} style={styles.names}>{names || players}</Text>
        {/* Every man for himself is what a round is unless it says otherwise. */}
        {(wide || teams) && <Text testID="history-mode" numberOfLines={1} style={styles.when}>{[teams && mode, wide && when].filter(Boolean).join(" · ")}</Text>}
      </View>
      <View style={styles.brought} {...a11yHidden()}>
        <Text style={[styles.points, points < 0 && styles.lost]}>{t("common.pointsAbbrev", { n: points })}</Text>
        {!wide && <Text style={styles.when}>{when}</Text>}
      </View>
      {/* Held open on a round with no replay too, so all the points share one edge. */}
      <View style={styles.replay} {...a11yHidden()}>
        {replayId !== null && <Ionicons name="play-circle-outline" size={IconOversized.replay} color={Colors.text} {...a11yHidden()} />}
      </View>
    </Strip>
  );
}

const styles = StyleSheet.create({
  figures: { flexDirection: "row", gap: FIGURES_GAP, paddingTop: HAT, marginHorizontal: Spacing.xs, width: MOST * FIGURE + (MOST - 1) * FIGURES_GAP },
  words: { flex: 1, minWidth: 0, gap: Spacing.xxs },
  names: { ...Type.bodyStrong, lineHeight: FontSize.sm * 1.2 },
  when: { ...Type.caption, color: Colors.textSecondary },
  points: { fontFamily: Font.title, fontSize: FontSize.lg, color: Colors.text, fontVariant: ["tabular-nums"] },
  brought: { minWidth: POINTS_W, alignItems: "flex-end" },
  lost: { color: Colors.loss },
  replay: { width: IconOversized.replay, alignItems: "center" },
});
