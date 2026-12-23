import { useCallback, useEffect, useState } from "react";
import { Pressable, StyleSheet, View, type LayoutChangeEvent } from "react-native";
import Animated, {
  Easing,
  ReduceMotion,
  useAnimatedReaction,
  useAnimatedStyle,
  useDerivedValue,
  useSharedValue,
  withTiming,
  type SharedValue,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import {
  ROUND_IDLE,
  ROUND_STEPS,
  roundGlow,
  roundOpen,
  roundRerank,
  roundRowCount,
  roundRowPop,
  roundRowTotal,
  type EndingSteps,
} from "@/lib/timeline/roundEnding";
import { MATCH_STEPS, matchActions, matchBoard, matchWinnerBox } from "@/lib/timeline/matchEnding";
import {
  MatchBoardButtons,
  MatchWinnerBox,
  matchWinnerSpoken,
  type MatchBoardActions,
  type MatchWinner,
} from "./matchBoard";
import { LinearGradient } from "expo-linear-gradient";
import Svg, { Path, Rect } from "react-native-svg";
import { TableText } from "./TableText";
import {
  Colors,
  Font,
  FontSize,
  Gradient,
  Layer,
  motionMs,
  Opacity,
  TeamColor,
  TEAM_RING,
  type Team,
  TOUCH_TARGET_MIN,
  Type,
  withAlpha,
} from "@/lib/theme";
import { usePrefersReducedMotion } from "@/lib/accessibility";
import { useTranslation } from "@/lib/i18n";
import { a11yGroup, a11yHidden, a11yState } from "@/lib/a11y";
import { useTraceSource } from "@/lib/e2eTrace";
import { positionLabel } from "@/lib/placement";
import { pillRace, pillRowName, type PillRow, type PillStandings } from "@/lib/game/scorePill";
import { tableFontSize } from "@/components/cardFaceModel";
import {
  BOARD_ACTIONS_AT,
  BOARD_H,
  CHIP_PX,
  HEADER_PX,
  PILL_BORDER,
  PILL_PLATE_STOPS,
  PILL_ROW,
  PILL_SHADOW,
  scorePillBox,
  scorePillFades,
  scorePillFloor,
  scorePillHeader,
  scorePillHitBox,
  scorePillLift,
  scorePillOpened,
  scorePillRow,
  type PillAnchor,
  type PillWords,
} from "./scorePillModel";

// ─── Score pill ───────────────────────────────────────────────────────────────
//
// Your points toward the target and your place, at the top right; a tap springs it open into
// the standings. Drawn 23.7 pt tall, pressed through a box at least TOUCH_TARGET_MIN tall
// around it. The mockup's `#score` is the specification (#1265).

const OPEN_EASING = Easing.out(Easing.back(1.70158));
const CLOSE_EASING = Easing.out(Easing.cubic);
const SHADOW = withAlpha(Colors.shadow, PILL_SHADOW.alpha);
const GLOW = withAlpha(Colors.goldLit, 0.55);
const GLOW_BLUR = 18;
const GAIN_FROM_SCALE = 0.5;
/** No window's centre line: the open panel has seen its window change. */
const MOVED = -1;
const DISC_GLOW = withAlpha(Colors.goldLit, 0.6);

// The mockup's px, multiplied by `anchor.unit`.
const PX = {
  padH: CHIP_PX.padH,
  between: HEADER_PX.between,
  icon: CHIP_PX.icon,
  youTracking: CHIP_PX.tracking,
  sepH: 11,
  badgeRadius: 4,
  badgePadH: CHIP_PX.badgePadH,
  badgePadV: 2,
  chevW: HEADER_PX.chevW,
  chevH: 5,
  progInset: 11,
  progBottom: 2.5,
  progH: 1.5,
  headTracking: CHIP_PX.tracking,
  subTracking: CHIP_PX.tracking,
  /** Under the header: the open panel's first row starts right below it, the board's lower. */
  headRule: { open: 2, board: 7 },
  rowRadius: 6,
  rowPadL: 6,
  rowPadR: 7,
  place: 10,
  disc: 16,
  discGlow: 8,
  bar: 54,
  barH: 4,
  tickH: 8,
  cell: 20,
  meBar: 2,
};

export function ScorePill({
  liveFit,
  fit,
  standings,
  target,
  single = false,
  open,
  onPress,
  anchor,
  onWord,
  ending,
  match = null,
}: {
  /** `pillFit` beside the turn chip as it is now. */
  liveFit: number;
  /** `liveFit` as it stood when the panel last started to open: an open panel keeps its size, short of a window change. */
  fit: SharedValue<number>;
  standings: PillStandings;
  target: number;
  /** A single round races to no target: the header names the format instead, and no closed face counts toward one. */
  single?: boolean;
  open: boolean;
  /** Toggles `open`. A tap elsewhere on the table closing it is the table's job. */
  onPress: () => void;
  anchor: PillAnchor;
  /** Hears how wide each of the closed pill's words is drawn, which `pillAround` sizes `anchor` by. */
  onWord: (word: keyof PillWords, width: number) => void;
  /** The ending's clock (`lib/timeline/roundEnding.ts`), which opens, counts in, re-ranks and closes the pill. */
  ending?: SharedValue<number>;
  /** The match is over: `ending` runs `lib/timeline/matchEnding.ts`, and the pill becomes the board. */
  match?: { winner: MatchWinner; winnerKeys: readonly string[]; actions: MatchBoardActions } | null;
}) {
  const { t, tn } = useTranslation();
  const reduce = usePrefersReducedMotion();
  const progress = useSharedValue(0);
  const idle = useSharedValue(ROUND_IDLE);
  const clock = ending ?? idle;
  const steps = match ? MATCH_STEPS : ROUND_STEPS;
  const boarding = match !== null;
  const boardProgress = useDerivedValue(() => (boarding ? matchBoard(clock.value) : 0));
  const shownOpen = useDerivedValue(() => Math.max(progress.value, roundOpen(clock.value, steps)));
  // A window that changed since the panel opened measures the chip afresh, so the fit follows it, back in the first window too.
  const openedIn = useSharedValue(anchor.centreX);
  const windowAt = anchor.centreX;
  useAnimatedReaction(
    () => ({ up: shownOpen.value > 0 || boardProgress.value > 0, now: liveFit }),
    ({ up, now }) => {
      if (!up) openedIn.set(windowAt);
      else if (openedIn.value !== windowAt) openedIn.set(MOVED);
      if (!up || openedIn.value !== windowAt) fit.set(now);
    }
  );
  const held = useDerivedValue(() => ({ ...anchor, fit: fit.value }));
  const [down, setDown] = useState(false);
  const [boardFilled, setBoardFilled] = useState(false);
  const [actionsLive, setActionsLive] = useState(false);
  useAnimatedReaction(
    () => [boardProgress.value > 0, boarding && matchActions(clock.value) >= 1] as const,
    ([filled, live], prev) => {
      if (filled !== prev?.[0]) scheduleOnRN(setBoardFilled, filled);
      if (live !== prev?.[1]) scheduleOnRN(setActionsLive, live);
    }
  );
  const u = anchor.unit;
  const mineRow = standings.rows.find((r) => r.mine);
  const glows = (mineRow?.gain ?? 0) > 0;

  const counts = standings.rows.map(({ key, before, total, order, beforePlace, place }) => ({ key, before, total, order, beforePlace, place }));
  const [countedJson, setCountedJson] = useState("[]");
  useAnimatedReaction(
    () => {
      const e = clock.value;
      const reranked = roundRerank(e, steps) >= 0.5;
      return JSON.stringify(counts.map((r) => ({ key: r.key, total: roundRowTotal(e, r, steps), place: reranked ? r.place : r.beforePlace })));
    },
    (json, prev) => {
      if (json !== prev) scheduleOnRN(setCountedJson, json);
    }
  );
  const counted: Pick<PillRow, "key" | "total" | "place">[] = JSON.parse(countedJson);
  // By key, not by position: the rows re-sort a render before the count over them reports.
  const shownOf = (row: PillRow) => counted.find((c) => c.key === row.key) ?? row;
  const mineShown = mineRow ? shownOf(mineRow) : null;

  useEffect(() => {
    progress.value = withTiming(open ? 1 : 0, {
      duration: motionMs("shift", reduce),
      easing: open ? OPEN_EASING : CLOSE_EASING,
      reduceMotion: ReduceMotion.Never,
    });
  }, [open, reduce, progress]);

  const traceRead = useCallback(() => {
    const box = scorePillBox(shownOpen.value, boardProgress.value, held.value);
    return { x: box.x, y: box.y, w: box.w, h: box.h, open: shownOpen.value };
  }, [shownOpen, boardProgress, held]);
  useTraceSource("scorePill", traceRead);

  const hitStyle = useAnimatedStyle(() => {
    const hit = scorePillHitBox(shownOpen.value, boardProgress.value, held.value, TOUCH_TARGET_MIN);
    const opacity = single ? scorePillOpened(shownOpen.value, boardProgress.value) : 1;
    return { left: hit.x, top: hit.y, width: hit.w, height: hit.h, opacity };
  });
  const pillStyle = useAnimatedStyle(() => {
    const box = scorePillBox(shownOpen.value, boardProgress.value, held.value);
    const hit = scorePillHitBox(shownOpen.value, boardProgress.value, held.value, TOUCH_TARGET_MIN);
    return { top: box.y - hit.y, width: box.w, height: box.h, borderRadius: box.radius };
  });
  const boardFloorStyle = useAnimatedStyle(() => ({ opacity: scorePillFloor(shownOpen.value, boardProgress.value) }));
  const liftStyle = useAnimatedStyle(() => ({ opacity: scorePillLift(shownOpen.value, boardProgress.value) }));
  const glowStyle = useAnimatedStyle(() => ({ opacity: roundGlow(clock.value, glows, steps) }));
  const winnerBoxStyle = useAnimatedStyle(() => ({ opacity: matchWinnerBox(clock.value) }));
  const actionsStyle = useAnimatedStyle(() => {
    const box = scorePillBox(shownOpen.value, boardProgress.value, held.value);
    const hit = scorePillHitBox(shownOpen.value, boardProgress.value, held.value, TOUCH_TARGET_MIN);
    return {
      transform: [{ translateX: box.x - hit.x + BOARD_ACTIONS_AT.x * u }, { translateY: box.y - hit.y + BOARD_ACTIONS_AT.y * u }],
      opacity: matchActions(clock.value),
    };
  });
  const shadowOf = ({ offsetY, blur }: { offsetY: number; blur: number }) => ({
    boxShadow: `0px ${offsetY * u}px ${blur * u}px ${PILL_SHADOW.spread * u}px ${SHADOW}`,
  });
  const chipStyle = useAnimatedStyle(() => ({ opacity: single ? 0 : scorePillFades(shownOpen.value, boardProgress.value).chip }));
  // Transparent is not enough: the rows would still be laid out past the pill, off the screen's right edge.
  const panelStyle = useAnimatedStyle(() => {
    const panel = scorePillFades(shownOpen.value, boardProgress.value).panel;
    return { opacity: panel, display: panel > 0 ? "flex" : "none" };
  });
  const headerStyle = useAnimatedStyle(() => {
    const at = scorePillHeader(boardProgress.value, u, fit.value);
    return { width: at.w, transformOrigin: "top left", transform: [{ translateX: at.x }, { translateY: at.y }, { scale: at.scale }] };
  });
  const ruleStyle = useAnimatedStyle(() => ({ transform: [{ translateY: boardProgress.value * (PX.headRule.board - PX.headRule.open) * u }] }));

  const measured = (word: keyof PillWords) => (e: LayoutChangeEvent) => onWord(word, e.nativeEvent.layout.width);

  const nameOf = (row: PillRow) => pillRowName(row, standings.teams, t);
  const mine = standings.mine;
  const label = mine
    ? tn("scorePill.a11yLabel", mine.total, { target, position: positionLabel(mine.place, t) })
    : t("scorePill.standings");
  const spokenStandings = [
    ...(match && boardFilled ? [matchWinnerSpoken(match.winner, t)] : []),
    t("scorePill.standings"),
    ...standings.rows.map((row) => tn("scorePill.a11yRow", row.total, { position: positionLabel(row.place, t), name: nameOf(row) })),
  ].join(" ");

  const small = tableFontSize(FontSize.xs, u);
  const progress01 = (total: number) => `${(Math.min(total, target) / target) * 100}%` as const;

  return (
    <Animated.View style={[styles.hit, hitStyle]}>
      {!boarding && (
        <Pressable
          testID="score-pill"
          onPress={onPress}
          onPressIn={() => setDown(true)}
          onPressOut={() => setDown(false)}
          accessibilityLabel={label}
          {...a11yState({ role: "button", expanded: open })}
          style={StyleSheet.absoluteFill}
        />
      )}
      <Animated.View pointerEvents="none" style={[styles.shadow, shadowOf(PILL_SHADOW.rest), pillStyle]} />
      <Animated.View pointerEvents="none" style={[styles.shadow, shadowOf(PILL_SHADOW.lifted), pillStyle, liftStyle]} />
      <Animated.View testID="score-pill-plate" pointerEvents="none" style={[styles.pill, pillStyle, down && !boarding && { opacity: Opacity.pressed }]}>
        <Animated.View testID="score-pill-board-floor" style={[StyleSheet.absoluteFill, styles.boardFloor, boardFloorStyle]} />
        <LinearGradient
          colors={[Colors.scorePillTop, Colors.scorePillFoot, Colors.scorePillFoot]}
          locations={PILL_PLATE_STOPS}
          style={StyleSheet.absoluteFill}
        />
        <Animated.View
          {...a11yHidden()}
          style={[styles.chip, { height: anchor.restH - 2, paddingHorizontal: PX.padH * u, gap: PX.between * u }, chipStyle]}
        >
          <Svg width={PX.icon * u} height={PX.icon * u} viewBox="0 0 11 11" preserveAspectRatio="xMidYMid meet" fill={Colors.gold}>
            <Rect x={0} y={5} width={3} height={6} rx={0.6} />
            <Rect x={4} y={1.5} width={3} height={9.5} rx={0.6} />
            <Rect x={8} y={3.5} width={3} height={7.5} rx={0.6} opacity={0.7} />
          </Svg>
          {mineShown ? (
            <>
              <TableText onLayout={measured("you")} style={[styles.you, { fontSize: small, letterSpacing: PX.youTracking * u }]}>
                {t("scorePill.you")}
              </TableText>
              <TableText testID="score-pill-total" onLayout={measured("total")} style={[styles.total, { fontSize: tableFontSize(FontSize.sm, u) }]}>
                {mineShown.total}
                <TableText style={[styles.of, { fontSize: small }]}>/{target}</TableText>
              </TableText>
              <View style={[styles.sep, { height: PX.sepH * u }]} />
              <View onLayout={measured("place")} style={[styles.badge, { borderRadius: PX.badgeRadius * u }]}>
                <LinearGradient
                  colors={Gradient.playButton}
                  start={{ x: 0, y: 0 }}
                  end={{ x: 1, y: 1 }}
                  style={StyleSheet.absoluteFill}
                />
                <TableText
                  style={[
                    styles.badgeText,
                    { fontSize: small, paddingHorizontal: PX.badgePadH * u, paddingVertical: PX.badgePadV * u },
                  ]}
                >
                  {positionLabel(mineShown.place, t)}
                </TableText>
              </View>
            </>
          ) : (
            <TableText onLayout={measured("title")} style={[styles.you, { fontSize: small, letterSpacing: PX.youTracking * u }]}>
              {t("scorePill.standings")}
            </TableText>
          )}
          <Chevron up={false} unit={u} />
        </Animated.View>
        {mineShown && (
          <Animated.View
            style={[
              styles.track,
              { left: PX.progInset * u, right: PX.progInset * u, bottom: PX.progBottom * u, height: PX.progH * u },
              chipStyle,
            ]}
          >
            <LinearGradient
              colors={[Colors.goldDark, Colors.goldLit]}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 0 }}
              style={[styles.trackFill, { width: progress01(mineShown.total) }]}
            />
          </Animated.View>
        )}
        <Animated.View
          testID="score-pill-panel"
          {...(open || boarding ? a11yGroup(spokenStandings) : a11yHidden())}
          style={[StyleSheet.absoluteFill, panelStyle]}
        >
          {match && boardFilled && (
            <Animated.View style={[StyleSheet.absoluteFill, winnerBoxStyle]}>
              <MatchWinnerBox winner={match.winner} unit={u} height={BOARD_H * u} />
            </Animated.View>
          )}
          <Animated.View {...a11yHidden()} style={[styles.header, { gap: PX.between * u }, headerStyle]}>
            <TableText style={[styles.head, { fontSize: small, letterSpacing: PX.headTracking * u }]}>
              {t("scorePill.standings")}
            </TableText>
            <View style={[styles.headSub, { gap: PX.between * u }]}>
              <TableText testID="score-pill-race" style={[styles.sub, { fontSize: small, letterSpacing: PX.subTracking * u }]}>
                {pillRace({ target, single }, t)}
              </TableText>
              {!boarding && <Chevron up unit={u} />}
            </View>
            <Animated.View testID="score-pill-rule" style={[styles.headRule, { bottom: -PX.headRule.open * u }, ruleStyle]}>
              <LinearGradient colors={[Colors.goldBorder, Colors.goldGhost]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={StyleSheet.absoluteFill} />
            </Animated.View>
          </Animated.View>
          {standings.rows.map((row, pos) => (
            <StandingRowView
              key={row.key}
              row={row}
              shown={shownOf(row)}
              name={nameOf(row)}
              initial={row.initial}
              pos={pos}
              board={boardProgress}
              ending={clock}
              steps={steps}
              won={boardFilled && (match?.winnerKeys.includes(row.key) ?? false)}
              fit={fit}
              team={standings.teams ? (row.key as Team) : null}
              unit={u}
              target={target}
            />
          ))}
        </Animated.View>
      </Animated.View>
      {match && boardFilled && (
        <Animated.View style={[styles.actions, actionsStyle]} pointerEvents="box-none">
          <MatchBoardButtons actions={match.actions} unit={u} live={actionsLive} />
        </Animated.View>
      )}
      <Animated.View testID="score-pill-glow" pointerEvents="none" style={[styles.shadow, styles.glow, { boxShadow: `0px 0px ${GLOW_BLUR * u}px ${GLOW}` }, pillStyle, glowStyle]} />
    </Animated.View>
  );
}

function StandingRowView({
  row,
  name,
  initial,
  pos,
  board,
  ending,
  steps,
  won,
  team,
  fit,
  unit: u,
  target,
  shown: { total, place },
}: {
  row: PillRow;
  name: string;
  initial: string;
  pos: number;
  board: SharedValue<number>;
  ending: SharedValue<number>;
  steps: EndingSteps;
  won: boolean;
  /** In teams mode, the team the row stands for: its disc is ringed in the team's colour. */
  team: Team | null;
  fit: SharedValue<number>;
  unit: number;
  target: number;
  shown: { total: number; place: number };
}) {
  const w = PILL_ROW.w * u;
  const h = PILL_ROW.h * u;
  const { before, total: after, order, beforePos } = row;
  const placed = useAnimatedStyle(() => {
    const at = scorePillRow(beforePos + (pos - beforePos) * roundRerank(ending.value, steps), board.value, u, fit.value);
    return {
      transform: [
        { translateX: at.x + (w * (at.scale - 1)) / 2 },
        { translateY: at.y + (h * (at.scale - 1)) / 2 },
        { scale: at.scale },
      ],
    };
  });
  const popStyle = useAnimatedStyle(() => {
    const pop = roundRowPop(ending.value, order, steps);
    return { opacity: Math.min(1, pop), transform: [{ scale: GAIN_FROM_SCALE + (1 - GAIN_FROM_SCALE) * pop }] };
  });
  const fillStyle = useAnimatedStyle(() => {
    const counted = before + (after - before) * roundRowCount(ending.value, order, steps);
    return { transform: [{ translateX: -(1 - Math.min(counted, target) / target) * PX.bar * u }] };
  });
  const text = tableFontSize(FontSize.xs, u);
  const bar = <View style={[styles.rowMineBar, { width: PX.meBar * u }]} />;
  return (
    <Animated.View
      {...a11yHidden()}
      testID="score-pill-row"
      style={[
        styles.row,
        { width: w, height: h, borderRadius: PX.rowRadius * u, paddingLeft: PX.rowPadL * u, paddingRight: PX.rowPadR * u, gap: PX.between * u },
        row.mine && styles.rowMine,
        // The winner's disc glows past its row, which a clip would cut: only its bar is clipped, below.
        !won && styles.rowClipped,
        placed,
      ]}
    >
      {row.mine && won ? (
        <View style={[StyleSheet.absoluteFill, styles.rowClipped, { borderRadius: PX.rowRadius * u }]} pointerEvents="none">
          {bar}
        </View>
      ) : (
        row.mine && bar
      )}
      <TableText testID={won ? "score-pill-winner-row" : undefined} style={[styles.place, won && styles.placeWon, { width: PX.place * u, fontSize: text }]}>
        {place}
      </TableText>
      <LinearGradient
        colors={[Colors.seatDisc, Colors.seatDiscDeep]}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={[
          styles.disc,
          { width: PX.disc * u, height: PX.disc * u, borderRadius: (PX.disc * u) / 2 },
          team && { borderColor: TeamColor[team], borderWidth: TEAM_RING * u },
          won && [styles.discWon, { boxShadow: `0px ${PILL_SHADOW.rest.offsetY * u}px ${PX.discGlow * u}px ${DISC_GLOW}` }],
        ]}
      >
        <TableText numberOfLines={1} style={[styles.discText, { fontSize: tableFontSize(FontSize.xs, u) }]}>
          {initial}
        </TableText>
      </LinearGradient>
      <TableText numberOfLines={1} style={[styles.name, row.mine && styles.nameMine, { fontSize: text }]}>
        {name}
      </TableText>
      <View style={[styles.bar, { width: PX.bar * u, height: PX.barH * u, borderRadius: (PX.barH * u) / 2 }]}>
        <Animated.View style={[styles.barFill, { borderRadius: (PX.barH * u) / 2 }, fillStyle]}>
          <LinearGradient
            colors={[Colors.goldDark, Colors.gold]}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 0 }}
            style={StyleSheet.absoluteFill}
          />
        </Animated.View>
        <View style={[styles.tick, { height: PX.tickH * u, top: ((PX.barH - PX.tickH) / 2) * u }]} />
      </View>
      <Animated.View style={popStyle}>
        <TableText
          style={[styles.gain, row.gain === 0 && styles.gainNone, { width: PX.cell * u, fontSize: tableFontSize(FontSize.xs, u) }]}
        >
          +{row.gain}
        </TableText>
      </Animated.View>
      <TableText style={[styles.rowTotal, { width: PX.cell * u, fontSize: tableFontSize(FontSize.sm, u) }]}>
        {total}
      </TableText>
    </Animated.View>
  );
}

function Chevron({ up, unit }: { up: boolean; unit: number }) {
  return (
    <Svg width={PX.chevW * unit} height={PX.chevH * unit} viewBox="0 0 7 5" preserveAspectRatio="xMidYMid meet">
      <Path
        d={up ? "M.8 4l2.7-2.6L6.2 4" : "M.8 1l2.7 2.6L6.2 1"}
        fill="none"
        stroke={Colors.textMuted}
        strokeWidth={1.2}
        strokeLinecap="round"
      />
    </Svg>
  );
}

const styles = StyleSheet.create({
  hit: { position: "absolute", zIndex: Layer.moment },
  shadow: { position: "absolute", right: 0 },
  pill: {
    position: "absolute",
    right: 0,
    overflow: "hidden",
    borderWidth: PILL_BORDER,
    borderColor: 'rgba(255,255,255,0.18)',
  },
  // The plate's own fill lets the felt through; the board covers the pile, which must not show.
  boardFloor: { backgroundColor: Colors.bg },
  chip: { position: "absolute", left: 0, top: 0, right: 0, flexDirection: "row", alignItems: "center" },
  you: { fontFamily: Font.rajdhaniSemiBold, color: 'rgba(255,255,255,0.8)' },
  total: { fontFamily: Font.rajdhaniBold, color: '#FFFFFF', fontVariant: ["tabular-nums"] },
  of: { fontFamily: Font.rajdhaniSemiBold, color: Colors.textMuted },
  sep: { width: StyleSheet.hairlineWidth, backgroundColor: Colors.goldBorder },
  badge: { overflow: "hidden" },
  badgeText: { fontFamily: Font.rajdhaniBold, color: Colors.badgeInk },
  track: { position: "absolute", backgroundColor: Colors.track, overflow: "hidden" },
  trackFill: { position: "absolute", left: 0, top: 0, bottom: 0 },
  header: { position: "absolute", left: 0, top: 0, flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  head: { ...Type.sectionLabel },
  headSub: { flexDirection: "row", alignItems: "center", flexShrink: 1 },
  sub: { fontFamily: Font.rajdhaniSemiBold, color: Colors.textMuted },
  headRule: { position: "absolute", left: 0, right: 0, height: StyleSheet.hairlineWidth },
  row: { position: "absolute", left: 0, top: 0, flexDirection: "row", alignItems: "center" },
  rowClipped: { overflow: "hidden" },
  rowMine: { backgroundColor: Colors.goldMuted },
  rowMineBar: { position: "absolute", left: 0, top: 0, bottom: 0, backgroundColor: Colors.gold },
  place: { fontFamily: Font.rajdhaniBold, color: Colors.textSecondary, textAlign: "center", fontVariant: ["tabular-nums"] },
  placeWon: { color: Colors.goldLit },
  disc: { alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: Colors.goldBorder },
  discWon: { borderColor: Colors.goldLit },
  actions: { position: "absolute", left: 0, top: 0 },
  discText: { fontFamily: Font.rajdhaniBold, color: Colors.text },
  name: { flex: 1, fontFamily: Font.rajdhaniSemiBold, color: Colors.textSecondary },
  nameMine: { color: Colors.goldLit },
  bar: { backgroundColor: Colors.track, overflow: "hidden" },
  barFill: { position: "absolute", left: 0, right: 0, top: 0, bottom: 0, overflow: "hidden" },
  glow: { borderWidth: 1, borderColor: Colors.goldLit },
  tick: { position: "absolute", right: -1, width: 1, backgroundColor: Colors.goldStrong },
  gain: { fontFamily: Font.rajdhaniBold, color: Colors.goldLit, textAlign: "right", fontVariant: ["tabular-nums"] },
  gainNone: { color: Colors.textSecondary },
  rowTotal: { fontFamily: Font.rajdhaniBold, color: Colors.text, textAlign: "right", fontVariant: ["tabular-nums"] },
});
