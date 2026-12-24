// The controls that turn a replay from something you watch into something you
// can read: a scrub bar, a move list, and a jump to the moments worth reaching.
//
// None of them hold a position of their own. The screen owns one number and
// derives the table from it (`replayStateAt`); everything here reports a new
// number and renders the one it is given, so there is no second copy of
// "where we are" to drift.

import React, { useMemo, useState } from "react";
import {
  Platform,
  View,
  Text,
  Pressable,
  ScrollView,
  StyleSheet,
  type AccessibilityProps,
  type GestureResponderEvent,
  type LayoutChangeEvent,
} from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import { cardRankText } from "@/lib/cardNames";
import type { ReplayDto, ReplayMoment } from "@/lib/game/replay";
import { Colors, Font, FontSize, IconSize, Layer, Radius, pressDim, Shadow, Spacing, TableLook, TOUCH_TARGET_MIN, Type } from "@/lib/theme";
import { a11yHidden, a11yValue } from "@/lib/a11y";
import { IconButton } from "@/components/IconButton";
import { uiFeedback } from "@/lib/device/feedback";
import type { TFn } from "@/lib/i18n";
import { comboMark, comboName } from "@/lib/comboName";
import { playerLabel } from "@/components/table/noticeModel";
import { viewerOwnsSeat } from "@/components/seatLayout";
import { COUNTER_W, transportPlan } from "@/components/replayDock";


const SCRUB_TRACK_H = 4;
const SCRUB_THUMB = 16;
const SCRUB_THUMB_RING = 2;
const MARKER_W = 2;
const MOVE_PANEL_W = 260;
const MOVE_NUM_W = 28;

/** Autoplay rates, cycled by one button rather than spent on a picker. */
export const REPLAY_SPEEDS = [1, 2, 0.5] as const;

/** What a move reads as: "Bomb - 7 7 7 7", or "passed". */
function moveActionText(replay: ReplayDto, index: number, t: TFn): string {
  const combo = replay.moves[index]?.combo;
  if (!combo) return t("replay.movePassed");
  const ranks = combo.cards.map((card) => cardRankText(card, t)).join(" ");
  return t("replay.movePlayed", { combo: comboName(combo.type, t), cards: ranks });
}

function positionText(index: number, total: number, t: TFn): string {
  return index < 0 ? t("replay.start") : t("replay.moveOf", { n: index + 1, total });
}

/** The keyboard half of the bar; a screen reader's half is its accessibility actions. */
function scrubKeys(to: Record<string, number>, onScrub: (index: number) => void): object {
  if (Platform.OS !== "web") return {};
  return {
    tabIndex: 0,
    onKeyDown: (e: React.KeyboardEvent) => {
      const target = to[e.key];
      if (target === undefined) return;
      e.preventDefault();
      onScrub(target);
    },
  };
}

function clampRatio(value: number): number {
  return Math.max(0, Math.min(1, value));
}

function ScrubBar({
  index,
  total,
  moments,
  onScrub,
  t,
}: {
  index: number;
  total: number;
  moments: ReplayMoment[];
  onScrub: (index: number) => void;
  t: TFn;
}) {
  const [width, setWidth] = useState(0);

  // -1 is the opening position, so the bar spans total + 1 stops.
  const progress = total > 0 ? clampRatio((index + 1) / total) : 0;

  const scrubTo = (event: GestureResponderEvent) => {
    const travel = width - SCRUB_THUMB;
    if (travel <= 0 || total <= 0) return;
    onScrub(Math.round(clampRatio((event.nativeEvent.locationX - SCRUB_THUMB / 2) / travel) * total) - 1);
  };

  return (
    <View
      testID="scrub-hit"
      style={styles.scrubHit}
      onLayout={(event: LayoutChangeEvent) => setWidth(event.nativeEvent.layout.width)}
      onStartShouldSetResponder={() => true}
      onMoveShouldSetResponder={() => true}
      onResponderTerminationRequest={() => false}
      onResponderGrant={scrubTo}
      onResponderMove={scrubTo}
      // Adjustable rather than a bare view: a scrubber that answers only to a
      // drag is unusable for anyone who cannot perform one.
      accessibilityRole="adjustable"
      accessibilityLabel={t("replay.scrubA11yLabel")}
      {...a11yValue({ min: 0, max: total, now: index + 1, text: positionText(index, total, t) })}
      {...scrubKeys({
        ArrowLeft: index - 1,
        ArrowDown: index - 1,
        ArrowRight: index + 1,
        ArrowUp: index + 1,
        Home: -1,
        End: total - 1,
      }, onScrub)}
      accessibilityActions={[{ name: "increment" }, { name: "decrement" }]}
      onAccessibilityAction={(event) => {
        if (event.nativeEvent.actionName === "increment") onScrub(index + 1);
        if (event.nativeEvent.actionName === "decrement") onScrub(index - 1);
      }}
    >
      <View testID="scrub-track" style={styles.scrubTrack} pointerEvents="none">
        <View style={[styles.scrubFill, { width: `${progress * 100}%` }]} />
        {moments.map((moment) => (
          <View
            key={`${moment.kind}-${moment.index}`}
            style={[
              styles.marker,
              moment.kind === "end" ? styles.markerEnd : styles.markerBomb,
              { left: `${total > 0 ? clampRatio((moment.index + 1) / total) * 100 : 0}%` },
            ]}
            {...a11yHidden()}
          >
            {moment.kind !== "end" && (
              <Ionicons name="flame" size={IconSize.s} color={Colors.accentText} style={styles.markerFlame} {...a11yHidden()} />
            )}
          </View>
        ))}
        <View testID="scrub-thumb" style={[styles.thumb, { left: `${progress * 100}%` }]} {...a11yHidden()} />
      </View>
    </View>
  );
}

/** A transport key showing a word rather than a glyph. */
function TextButton({ text, label, onPress }: { text: string; label: string; onPress: () => void }) {
  return (
    <Pressable
      onPress={() => {
        uiFeedback("selection");
        onPress();
      }}
      style={pressDim(styles.button)}
      accessibilityRole="button"
      accessibilityLabel={label}
    >
      <Text style={styles.buttonText} {...a11yHidden()}>
        {text}
      </Text>
    </Pressable>
  );
}

/**
 * The transport's own chrome around the shared control. Each prop is passed
 * through by name rather than spread: the icon subset resolver follows a prop
 * back to its call sites, and it cannot see through a spread.
 */
function TransportKey({
  name,
  label,
  onPress,
  primary = false,
}: {
  name: React.ComponentProps<typeof Ionicons>["name"];
  label: string;
  onPress: () => void;
  /** The one key the transport is about — play or pause — lit gold like a primary button. */
  primary?: boolean;
}) {
  return (
    <IconButton
      name={name}
      label={label}
      onPress={onPress}
      haptic="selection"
      size="m"
      color={primary ? Colors.actionInk : Colors.controlInk}
      style={[styles.button, primary && styles.buttonPrimary]}
    />
  );
}

export function ReplayTransport({
  index,
  total,
  moments,
  playing,
  atEnd,
  speed,
  movesOpen,
  onScrub,
  onStep,
  onRestart,
  onTogglePlay,
  onCycleSpeed,
  onJump,
  onToggleMoves,
  onQuit,
  t,
}: {
  index: number;
  total: number;
  moments: ReplayMoment[];
  playing: boolean;
  atEnd: boolean;
  speed: number;
  movesOpen: boolean;
  onScrub: (index: number) => void;
  onStep: (delta: number) => void;
  onRestart: () => void;
  onTogglePlay: () => void;
  onCycleSpeed: () => void;
  onJump: () => void;
  onToggleMoves: () => void;
  onQuit: () => void;
  t: TFn;
}) {
  const [width, setWidth] = useState(0);
  const compact = width > 0 && transportPlan(width).compact;
  return (
    <View
      testID="transport"
      style={[styles.transport, compact && styles.transportCompact]}
      onLayout={(event: LayoutChangeEvent) => setWidth(event.nativeEvent.layout.width)}
    >
        <TransportKey name="arrow-back-outline" label={t("common.back")} onPress={onQuit} />
        {!compact && (
          <TransportKey name="play-skip-back-outline" label={t("replay.restartA11yLabel")} onPress={onRestart} />
        )}
        <TransportKey name="chevron-back-outline" label={t("replay.prevA11yLabel")} onPress={() => onStep(-1)} />
        <TransportKey
          name={playing ? "pause" : "play"}
          label={t(playing ? "replay.pauseA11yLabel" : atEnd ? "replay.playAgainA11yLabel" : "replay.playA11yLabel")}
          onPress={onTogglePlay}
          primary
        />
        <TransportKey name="chevron-forward-outline" label={t("replay.nextA11yLabel")} onPress={() => onStep(1)} />
        <TextButton
          label={t("replay.speedA11yLabel", { value: t("replay.speedValue", { n: speed }) })}
          text={t("replay.speedValue", { n: speed })}
          onPress={onCycleSpeed}
        />
        {moments.length > 0 && !compact && (
          <TransportKey name="flash-outline" label={t("replay.jumpA11yLabel")} onPress={onJump} />
        )}
        <TransportKey
          name={movesOpen ? "list-circle-outline" : "list-outline"}
          label={movesOpen ? t("replay.moveListCloseA11yLabel") : t("replay.movesToggleA11yLabel")}
          onPress={onToggleMoves}
        />
        {!compact && (
          <Text style={styles.counter}>
            {positionText(index, total, t)}
          </Text>
        )}
        <ScrubBar index={index} total={total} moments={moments} onScrub={onScrub} t={t} />
    </View>
  );
}

export function ReplayMoveList({
  replay,
  index,
  onJumpTo,
  onClose,
  viewerSeat,
  watching,
  t,
  veiled,
}: {
  replay: ReplayDto;
  index: number;
  onJumpTo: (index: number) => void;
  onClose: () => void;
  viewerSeat: number;
  watching: boolean;
  t: TFn;
  veiled?: AccessibilityProps;
}) {
  const rows = useMemo(
    () =>
      replay.moves.map((move, i) => ({
        i,
        // The seats handed in here already carry the deleted-player fallback,
        // so a name an account deletion erased cannot reappear in this list.
        name: playerLabel(viewerOwnsSeat(move.seat, viewerSeat, watching), replay.seats[move.seat]?.name ?? "", t),
        action: moveActionText(replay, i, t),
        mark: comboMark(move.combo?.type),
      })),
    [replay, viewerSeat, watching, t]
  );

  return (
    <View testID="move-list" {...veiled} style={styles.movePanel}>
      <View style={styles.movePanelHead}>
        <Text style={styles.movePanelTitle}>{t("replay.moveListTitle")}</Text>
        <TransportKey name="close-outline" label={t("replay.moveListCloseA11yLabel")} onPress={onClose} />
      </View>
      {rows.length === 0 ? (
        <Text style={styles.moveEmpty}>{t("replay.moveListEmpty")}</Text>
      ) : (
        <ScrollView style={styles.moveScroll}>
          {rows.map((row) => (
            <Pressable
              key={row.i}
              onPress={() => {
                uiFeedback("selection");
                onJumpTo(row.i);
              }}
              style={pressDim(styles.moveRow, row.i === index && styles.moveRowCurrent)}
              accessibilityRole="button"
              accessibilityLabel={t(row.i === index ? "replay.moveRowCurrentA11yLabel" : "replay.moveRowA11yLabel", {
                n: row.i + 1,
                name: row.name,
                action: row.action,
              })}
            >
              <Text style={styles.moveNum} {...a11yHidden()}>
                {row.i + 1}
              </Text>
              <Text style={styles.moveName} numberOfLines={1} {...a11yHidden()}>
                {row.name}
              </Text>
              {row.mark && (
                <Ionicons
                  name={row.mark === "bomb" ? "flame" : "star"}
                  size={IconSize.s}
                  color={Colors.accentText}
                  {...a11yHidden()}
                />
              )}
              <Text style={styles.moveAction} numberOfLines={1} {...a11yHidden()}>
                {row.action}
              </Text>
            </Pressable>
          ))}
        </ScrollView>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  transport: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.sm,
    paddingHorizontal: Spacing.md,
    borderRadius: Radius.key,
    backgroundColor: TableLook.ink,
    boxShadow: `inset 0 0 0 1px ${TableLook.inkEdge}`,
  },
  button: {
    minWidth: TOUCH_TARGET_MIN,
    minHeight: TOUCH_TARGET_MIN,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: Radius.key,
  },
  transportCompact: { gap: Spacing.xs, paddingHorizontal: Spacing.sm },
  buttonPrimary: { backgroundColor: Colors.action },
  buttonText: {
    fontFamily: Font.title,
    fontSize: FontSize.sm,
    color: Colors.controlInk,
    paddingHorizontal: Spacing.sm,
    fontVariant: ["tabular-nums"],
  },
  counter: {
    ...Type.caption,
    color: Colors.textSecondary,
    marginLeft: Spacing.xs,
    minWidth: COUNTER_W,
    fontVariant: ["tabular-nums"],
  },
  scrubHit: {
    flex: 1,
    minWidth: 0,
    height: TOUCH_TARGET_MIN,
    justifyContent: "center",
  },
  scrubTrack: {
    height: SCRUB_TRACK_H,
    marginHorizontal: SCRUB_THUMB / 2,
    borderRadius: Radius.full,
    backgroundColor: Colors.track,
  },
  scrubFill: {
    height: SCRUB_TRACK_H,
    borderRadius: Radius.full,
    backgroundColor: Colors.chosen,
  },
  marker: {
    position: "absolute",
    width: MARKER_W,
    top: -SCRUB_TRACK_H,
    bottom: -SCRUB_TRACK_H,
    borderRadius: Radius.full,
  },
  markerBomb: { backgroundColor: Colors.mark },
  markerFlame: { position: "absolute", top: -IconSize.s, left: -(IconSize.s - MARKER_W) / 2 },
  markerEnd: { backgroundColor: Colors.textMuted },
  thumb: {
    position: "absolute",
    top: (SCRUB_TRACK_H - SCRUB_THUMB) / 2,
    width: SCRUB_THUMB,
    height: SCRUB_THUMB,
    borderRadius: Radius.full,
    backgroundColor: Colors.scrubKnob,
    borderWidth: SCRUB_THUMB_RING,
    borderColor: Colors.bg,
    marginLeft: -SCRUB_THUMB / 2,
    ...Shadow.raised,
  },
  movePanel: {
    position: "absolute",
    zIndex: Layer.sheet,
    right: Spacing.md,
    top: Spacing.md,
    bottom: Spacing.md,
    width: MOVE_PANEL_W,
    borderRadius: Radius.lg,
    borderWidth: 1,
    borderColor: Colors.edge,
    backgroundColor: Colors.overlayStrong,
    padding: Spacing.sm,
    ...Shadow.overlay,
  },
  movePanelHead: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingLeft: Spacing.xs,
  },
  movePanelTitle: {
    ...Type.heading,
    fontSize: FontSize.lg,
  },
  moveScroll: {
    marginTop: Spacing.xs,
  },
  moveRow: {
    minHeight: TOUCH_TARGET_MIN,
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.sm,
    paddingVertical: Spacing.xs,
    paddingHorizontal: Spacing.xs,
    borderRadius: Radius.md,
  },
  moveRowCurrent: {
    backgroundColor: Colors.fillStrong,
  },
  moveNum: {
    ...Type.caption,
    color: Colors.textMuted,
    minWidth: MOVE_NUM_W,
    textAlign: "right",
    fontVariant: ["tabular-nums"],
  },
  moveName: {
    ...Type.caption,
    color: Colors.text,
    flexShrink: 1,
  },
  moveAction: {
    ...Type.caption,
    color: Colors.accentText,
    flexShrink: 1,
  },
  moveEmpty: {
    ...Type.caption,
    color: Colors.textMuted,
    marginTop: Spacing.sm,
  },
});
