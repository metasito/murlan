// The controls that turn a replay from something you watch into something you
// can read: a scrub bar, a move list, and a jump to the moments worth reaching.
//
// None of them hold a position of their own. The screen owns one number and
// derives the table from it (`replayStateAt`); everything here reports a new
// number and renders the one it is given, so there is no second copy of
// "where we are" to drift.

import React, { useMemo, useRef, useState } from "react";
import {
  Platform,
  View,
  Text,
  ScrollView,
  type ScrollViewInstance,
  StyleSheet,
  type GestureResponderEvent,
  type LayoutChangeEvent,
} from "react-native";
import { Pressable } from "@/components/parts/Pressable";
import Ionicons from "@expo/vector-icons/Ionicons";
import Svg, { Path } from "react-native-svg";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { cardRankText } from "@/lib/cardNames";
import { nextMoment, type ReplayDto, type ReplayMoment } from "@/lib/game/replay";
import { Colors, Enamel, FontSize, IconSize, Radius, pressDim, Shadow, Spacing, Surface, TOUCH_TARGET_MIN, Type, TEXT_FIT_MIN_SCALE } from "@/lib/theme";
import { a11yHidden, a11yValue } from "@/lib/a11y";
import { IconButton } from "@/components/IconButton";
import { suitMarksPath } from "@/components/cardFaceModel";
import { useByKey } from "@/components/useByKey";
import { Slab, SlabKey, SlabText } from "@/components/parts/Slab";
import { uiFeedback } from "@/lib/device/feedback";
import type { TFn } from "@/lib/i18n";
import { comboMark, comboName } from "@/lib/comboName";
import { playerLabel } from "@/components/table/noticeModel";
import { viewerOwnsSeat } from "@/components/seatLayout";
import { transportSize } from "@/components/replayDock";
import { useOrientedWindow } from "@/lib/device/orientation";
import { useMoreBelow } from "@/components/useMoreBelow";
import { fadedEdges } from "@/lib/platform";
import { clamp01 } from "@/lib/timeline/easing";

/** The bar on a phone: its line lies along its top edge, and is taken hold of over it. */
const EDGE = 14;
const EDGE_TO_KEYS = 12;
const CORNER = 12;
const SCRUB_TRACK_H = 6;
const SCRUB_THUMB = 18;
const SCRUB_THUMB_RING = 2;
const MARK = 18;
const PLAY_W = 64;
const SPEED_W = 48;
const MOVES_W = 118;
const MOVE_NUM_W = 28;
const FADE = 16;
const SPADE = suitMarksPath("spades", [{ x: 0.5, y: 0.5, size: 0.66, flipped: false }]);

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
  return clamp01(value);
}

/** A bomb or a royal straight: a black suit, or a star, on a gold disc. */
function GrandMark({ of, k }: { of: "bomb" | "royal"; k: number }) {
  const size = MARK * k;
  return (
    <View testID={`mark-${of}`} style={[styles.grand, { width: size, height: size }]} {...a11yHidden()}>
      {of === "bomb" ? (
        <Svg width={size} height={size} viewBox="0 0 1 1" preserveAspectRatio="none">
          <Path fill={Enamel.gold.ink} d={SPADE} />
        </Svg>
      ) : (
        <Ionicons name="star" size={IconSize.s * k} color={Enamel.gold.ink} {...a11yHidden()} />
      )}
    </View>
  );
}

function ScrubBar({ index, total, moments, k, onScrub, t }: { index: number; total: number; moments: ReplayMoment[]; k: number; onScrub: (index: number) => void; t: TFn }) {
  const [width, setWidth] = useState(0);
  const knob = SCRUB_THUMB * k;
  const track = SCRUB_TRACK_H * k;
  const mark = MARK * k;
  const { byKey, focus } = useByKey();

  // -1 is the opening position, so the bar spans total + 1 stops.
  const progress = total > 0 ? clampRatio((index + 1) / total) : 0;
  const next = nextMoment(moments, index);

  const dragged = useRef(index);
  const scrubTo = (event: GestureResponderEvent, from: number | null) => {
    const travel = width - knob;
    if (travel <= 0 || total <= 0) return;
    const to = Math.round(clampRatio((event.nativeEvent.locationX - knob / 2) / travel) * total) - 1;
    dragged.current = to;
    if (from !== null && moments.some(({ index: at, kind }) => kind !== "end" && (from < at ? at <= to : to <= at && at < from))) uiFeedback("light");
    onScrub(to);
  };

  return (
    <View
      testID="scrub-hit"
      style={[styles.scrubHit, styles.ringless, { height: TOUCH_TARGET_MIN * k, top: ((EDGE_TO_KEYS - TOUCH_TARGET_MIN) * k), paddingBottom: EDGE_TO_KEYS * k - track }]}
      onLayout={(event: LayoutChangeEvent) => setWidth(event.nativeEvent.layout.width)}
      onStartShouldSetResponder={() => true}
      onMoveShouldSetResponder={() => true}
      onResponderTerminationRequest={() => false}
      onResponderGrant={(event) => scrubTo(event, null)}
      onResponderMove={(event) => scrubTo(event, dragged.current)}
      // Adjustable rather than a bare view: a scrubber that answers only to a
      // drag is unusable for anyone who cannot perform one.
      accessibilityRole="adjustable"
      accessibilityLabel={t("replay.scrubA11yLabel")}
      {...a11yValue({ min: 0, max: total, now: index + 1, text: positionText(index, total, t) })}
      {...focus}
      {...scrubKeys({
        ArrowLeft: index - 1,
        ArrowDown: index - 1,
        ArrowRight: index + 1,
        ArrowUp: index + 1,
        Home: -1,
        End: total - 1,
        ...(next && { PageDown: next.index }),
      }, onScrub)}
      accessibilityActions={[{ name: "increment" }, { name: "decrement" }, ...(next ? [{ name: "jump", label: t("replay.jumpA11yLabel") }] : [])]}
      onAccessibilityAction={(event) => {
        if (event.nativeEvent.actionName === "increment") onScrub(index + 1);
        if (event.nativeEvent.actionName === "decrement") onScrub(index - 1);
        if (event.nativeEvent.actionName === "jump" && next) onScrub(next.index);
      }}
    >
      <View testID="scrub-track" style={[styles.scrubTrack, { height: track, marginHorizontal: knob / 2 }]} pointerEvents="none">
        <View style={[styles.scrubFill, { width: `${progress * 100}%`, height: track }]} />
        {moments.filter((moment) => moment.kind !== "end").map((moment) => (
          <View key={moment.index} style={[styles.mark, { top: (track - mark) / 2, marginLeft: -mark / 2, left: `${clampRatio((moment.index + 1) / total) * 100}%` }]}>
            <GrandMark of={moment.kind === "bomb" ? "bomb" : "royal"} k={k} />
          </View>
        ))}
        <View testID="scrub-thumb" style={[styles.thumb, { width: knob, height: knob, top: (track - knob) / 2, marginLeft: -knob / 2, left: `${progress * 100}%` }, byKey && styles.thumbRing]} {...a11yHidden()} />
      </View>
    </View>
  );
}

/** `transportSize` of this window. */
export function useTransportSize(): ReturnType<typeof transportSize> {
  const { width, height } = useOrientedWindow();
  const { bottom, left, right } = useSafeAreaInsets();
  return transportSize({ width, height, bottom, left, right });
}

/**
 * One key of the bar. Each prop is passed by name rather than spread: the icon subset resolver
 * follows a prop back to its call sites, and it cannot see through a spread.
 */
function TransportKey({ name, label, onPress, k, primary = false }: { name: React.ComponentProps<typeof Ionicons>["name"]; label: string; onPress: () => void; k: number; /** The one key the bar is about. */ primary?: boolean }) {
  return (
    <SlabKey k={k} label={label} onPress={onPress} feedback="selection" gold={primary} style={{ width: (primary ? PLAY_W : TOUCH_TARGET_MIN) * k, height: TOUCH_TARGET_MIN * k }}>
      <Ionicons name={name} size={(primary ? IconSize.l : IconSize.m) * k} color={primary ? Enamel.gold.ink : Enamel.slab.ink} {...a11yHidden()} />
    </SlabKey>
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
  onTogglePlay,
  onCycleSpeed,
  onToggleMoves,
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
  onTogglePlay: () => void;
  onCycleSpeed: () => void;
  onToggleMoves: () => void;
  t: TFn;
}) {
  const { k, bar, margin } = useTransportSize();
  const gap = Spacing.sm * k;
  const word = { height: TOUCH_TARGET_MIN * k };
  const speedWord = t("replay.speedValue", { n: speed });
  return (
    <Slab testID="transport" k={k} corner={CORNER} style={[styles.transport, { height: bar, marginHorizontal: margin, paddingTop: EDGE_TO_KEYS * k, paddingHorizontal: EDGE * k }]}>
      <View style={styles.side}>
        <SlabKey k={k} label={t("replay.speedA11yLabel", { value: speedWord })} onPress={onCycleSpeed} feedback="selection" style={[word, { width: SPEED_W * k }]}>
          <SlabText size={FontSize.sm * k}>{speedWord}</SlabText>
        </SlabKey>
      </View>
      <View style={[styles.keys, { gap }]}>
        <TransportKey k={k} name="chevron-back-outline" label={t("replay.prevA11yLabel")} onPress={() => onStep(-1)} />
        <TransportKey
          k={k}
          name={playing ? "pause" : atEnd ? "refresh-outline" : "play"}
          label={t(playing ? "replay.pauseA11yLabel" : atEnd ? "replay.playAgainA11yLabel" : "replay.playA11yLabel")}
          onPress={onTogglePlay}
          primary
        />
        <TransportKey k={k} name="chevron-forward-outline" label={t("replay.nextA11yLabel")} onPress={() => onStep(1)} />
      </View>
      <View style={[styles.side, styles.last]}>
        <SlabKey
          k={k}
          label={`${positionText(index, total, t)}. ${t(movesOpen ? "replay.moveListCloseA11yLabel" : "replay.movesToggleA11yLabel")}`}
          expanded={movesOpen}
          onPress={onToggleMoves}
          feedback="selection"
          style={[word, { width: MOVES_W * k }]}
        >
          <SlabText size={FontSize.sm * k}>{positionText(index, total, t)}</SlabText>
        </SlabKey>
      </View>
      <ScrubBar index={index} total={total} moments={moments} k={k} onScrub={onScrub} t={t} />
    </Slab>
  );
}

export function ReplayMoveList({
  replay,
  index,
  onJumpTo,
  onClose,
  viewerSeat,
  watching,
  w,
  over,
  t,
}: {
  replay: ReplayDto;
  index: number;
  onJumpTo: (index: number) => void;
  onClose: () => void;
  viewerSeat: number;
  watching: boolean;
  w: number;
  /** It lies over the table, which has no room beside it. */
  over: boolean;
  t: TFn;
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

  const list = useRef<ScrollViewInstance>(null);
  const { hasPast, hasMore, scroller } = useMoreBelow(FADE);
  // It opens on the move the table shows, two of the ones before it over it.
  const toCurrent = () => list.current?.scrollTo({ y: Math.max(0, index - 2) * TOUCH_TARGET_MIN, animated: false });

  const { right } = useSafeAreaInsets();

  return (
    <View testID="move-list" style={[styles.movePanel, over && styles.moveOver, { width: w, paddingRight: right + Spacing.sm }]}>
      <View style={styles.movePanelHead}>
        <Text style={styles.movePanelTitle}>{t("replay.moveListTitle")}</Text>
        <IconButton name="close-outline" label={t("replay.moveListCloseA11yLabel")} onPress={onClose} haptic="selection" />
      </View>
      {rows.length === 0 ? (
        <Text style={styles.moveEmpty}>{t("replay.moveListEmpty")}</Text>
      ) : (
        <ScrollView ref={list} {...scroller} onLayout={(e) => { scroller.onLayout(e); toCurrent(); }} style={[styles.moveScroll, fadedEdges(hasPast ? FADE : 0, hasMore ? FADE : 0)]}>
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
              <View style={styles.moveSaid}>
              <Text style={styles.moveName} numberOfLines={1} {...a11yHidden()} adjustsFontSizeToFit minimumFontScale={TEXT_FIT_MIN_SCALE}>
                {row.name}
              </Text>
                <View style={styles.moveDone}>
                  {row.mark && <GrandMark of={row.mark} k={1} />}
                  <Text style={[styles.moveAction, row.mark && styles.moveGrand]} numberOfLines={1} {...a11yHidden()} adjustsFontSizeToFit minimumFontScale={TEXT_FIT_MIN_SCALE}>
                    {row.action}
                  </Text>
                </View>
              </View>
            </Pressable>
          ))}
        </ScrollView>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  transport: { flexDirection: "row", alignItems: "flex-start" },
  side: { flex: 1, flexDirection: "row" },
  last: { justifyContent: "flex-end" },
  keys: { flexDirection: "row" },
  scrubHit: { position: "absolute", left: 0, right: 0, justifyContent: "flex-end" },
  ringless: Platform.select({ web: { outlineStyle: "none" } as object, default: {} }),
  thumbRing: { borderColor: Colors.text, outlineWidth: SCRUB_THUMB_RING, outlineColor: Colors.bg, outlineStyle: "solid" },
  scrubTrack: { borderRadius: Radius.full, ...Surface.sunk },
  scrubFill: { borderRadius: Radius.full, backgroundColor: Colors.mark },
  mark: { position: "absolute" },
  grand: { borderRadius: Radius.full, backgroundColor: Enamel.gold.face, borderWidth: 1, borderColor: Colors.bg, alignItems: "center", justifyContent: "center" },
  thumb: {
    position: "absolute",
    borderRadius: Radius.full,
    backgroundColor: Colors.scrubKnob,
    borderWidth: SCRUB_THUMB_RING,
    borderColor: Colors.bg,
    ...Shadow.raised,
  },
  movePanel: { flex: 1, padding: Spacing.sm, ...Surface.ground, borderWidth: 0, borderRadius: 0 },
  moveOver: { borderTopLeftRadius: Radius.lg, borderBottomLeftRadius: Radius.lg },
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
  moveRowCurrent: Surface.sunk,
  moveNum: {
    ...Type.body,
    color: Colors.textMuted,
    minWidth: MOVE_NUM_W,
    textAlign: "right",
    fontVariant: ["tabular-nums"],
  },
  moveName: {
    ...Type.body,
    color: Colors.text,
    flexShrink: 1,
  },
  /** What was done stands beside who did it, or under them where the two are longer than the list. */
  moveSaid: { flex: 1, flexDirection: "row", flexWrap: "wrap", alignItems: "center", columnGap: Spacing.sm },
  moveDone: { flexDirection: "row", alignItems: "center", gap: Spacing.xs, maxWidth: "100%" },
  moveAction: { ...Type.body, color: Colors.textSecondary, flexShrink: 1 },
  moveGrand: { color: Colors.accentText },
  moveEmpty: {
    ...Type.body,
    color: Colors.textMuted,
    marginTop: Spacing.sm,
  },
});
