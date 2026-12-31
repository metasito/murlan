import { memo, useCallback, useEffect, useState } from "react";
import { propsEqualExcept, sameData } from "@/lib/memo";
import { PixelRatio, StyleSheet, View, type LayoutChangeEvent } from "react-native";
import { Pressable } from "@/components/parts/Pressable";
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
  roundRerank,
  roundRowPop,
  roundRowTotal,
} from "@/lib/timeline/roundEnding";
import { Figure, FIGURE_OVER_MEDAL } from "@/components/parts/Figure";
import type { RowFigures } from "./matchBoard";
import { Gradient } from "@/components/parts/Gradient";
import Svg, { Path } from "react-native-svg";
import { TableText } from "./TableText";
import { TeamRing } from "@/components/TeamMark";
import {
  Colors,
  Enamel,
  Font,
  Layer,
  motionMs,
  Opacity,
  TableLook,
  TEAM_RING,
  type Team,
  withAlpha,
} from "@/lib/theme";
import { usePrefersReducedMotion } from "@/lib/accessibility";
import { useTranslation } from "@/lib/i18n";
import { a11yGroup, a11yHidden, a11yState } from "@/lib/a11y";
import { useTraceSource } from "@/lib/e2eTrace";
import { positionLabel } from "@/lib/placement";
import { pillRace, pillRowName, type PillRow, type PillStandings } from "@/lib/game/scorePill";
import { tableFontSize } from "@/components/cardFaceModel";
import { LEAST } from "@/components/nameFit";
import { SLAB_SIDE, topRowTouch } from "@/components/seatLayout";
import {
  PILL_BORDER,
  PILL_FACE,
  PILL_HEADER,
  PILL_ROW,
  PILL_ROW_SET,
  rowNameNeed,
  rowNameRoom,
  rowNameSet,
  PILL_SHADOW,
  scorePillBox,
  scorePillFades,
  scorePillHitBox,
  scorePillRow,
  type PillAnchor,
  type PillWords,
} from "./scorePillModel";
import { boxStyle } from "@/components/boxStyle";
import { Slab } from "@/components/parts/Slab";
import { evenly } from "@/lib/evenly";

// ─── Score pill ───────────────────────────────────────────────────────────────
//
// Your place and your points toward the target, beside the menu key; a tap springs it open into the standings.

const OPEN_EASING = Easing.out(Easing.back(1.70158));
const CLOSE_EASING = Easing.out(Easing.cubic);
const SHADOW = withAlpha(Colors.shadow, PILL_SHADOW.alpha);
const GLOW = withAlpha(Colors.accentText, 0.55);
const GLOW_BLUR = 18;
const GAIN_FROM_SCALE = 0.5;
/** No window's centre line: the open panel has seen its window change. */
const MOVED = -1;
/** The closed pill's words are laid out in this much, past the pill's own edge: in its width, which follows them, new words would wrap until it had grown. */
const WORDS_ROOM = 400;

// The open panel's own px, multiplied by `anchor.unit`.
const PX = { ...PILL_ROW_SET, chevH: 5, rowRadius: 7 };

/** The closed pill's words: the viewer's place once anybody has points, theirs and what they race to; two teams' points, theirs first; or its title where they hold no seat. */
export function pillSays(mine: { place: number | null; total: number; target: number; them?: number } | undefined, brief: boolean, t: ReturnType<typeof useTranslation>["t"]): { place: string | null; total: number; of: string } | string {
  if (!mine) return t("scorePill.standings");
  if (mine.them !== undefined) return { place: t("scorePill.us"), total: mine.total, of: brief ? ` – ${mine.them}` : `  ${t("scorePill.them")} ${mine.them}` };
  const position = mine.place === null ? null : positionLabel(mine.place, t);
  return { place: position !== null && !brief ? t("scorePill.place", { position }) : position, total: mine.total, of: brief ? `/${mine.target}` : t("scorePill.of", { target: mine.target }) };
}

/** A row's name on the table: a team is ours or theirs, as the closed pill calls it, and has its label only for whoever plays in neither. */
export function standingName(row: PillRow, standings: PillStandings, t: ReturnType<typeof useTranslation>["t"]): string {
  return standings.teams && standings.mine ? t(row.mine ? "scorePill.us" : "scorePill.them") : pillRowName(row, standings.teams, t);
}

/** Whether some row was paid points, for which the panel keeps a column. */
const pillGains = (standings: PillStandings) => standings.rows.some((row) => row.gain > 0);

/** What the open panel is grown for (`pillOpen`). */
export function usePillNeeds(standings: PillStandings | undefined) {
  const { t, locale } = useTranslation();
  if (!standings) return null;
  return {
    name: Math.max(...standings.rows.map((row) => rowNameNeed(standingName(row, standings, t), locale, PixelRatio.getFontScale()))),
    figures: standings.teams ? 2 : 1,
    gains: pillGains(standings),
  };
}

type Translate = ReturnType<typeof useTranslation>;

/** The standings read out, best first. */
export function standingsSpoken(standings: PillStandings, t: Translate["t"], tn: Translate["tn"]): string {
  return [
    t("scorePill.standings"),
    ...standings.rows.map((row) => tn("scorePill.a11yRow", row.total, { position: positionLabel(row.place, t), name: standingName(row, standings, t) })),
  ].join(" ");
}

export const ScorePill = memo(function ScorePill({
  liveFit,
  fit,
  standings,
  target,
  open,
  onPress,
  anchor,
  onWord,
  ending,
  figures,
  away = false,
}: {
  /** `pillFit` as the table is now. */
  liveFit: number;
  /** `liveFit` as it stood when the panel last started to open: an open panel keeps its size, short of a window change. */
  fit: SharedValue<number>;
  standings: PillStandings;
  target: number;
  open: boolean;
  /** Toggles `open`. A tap elsewhere on the table closing it is the table's job. */
  onPress: () => void;
  anchor: PillAnchor;
  /** Hears how wide each of the closed pill's words is drawn, which `pillAround` sizes `anchor` by. */
  onWord: (word: keyof PillWords, width: number) => void;
  /** The ending's clock (`lib/timeline/roundEnding.ts`), which counts the points in and re-ranks them. */
  ending?: SharedValue<number>;
  figures: RowFigures;
  /** The match's end stands in front of it: it takes no press and is read by nobody. */
  away?: boolean;
}) {
  const { t, tn } = useTranslation();
  const reduce = usePrefersReducedMotion();
  const shownOpen = useSharedValue(0);
  const idle = useSharedValue(ROUND_IDLE);
  const clock = ending ?? idle;
  // Its rows are built the first time it opens.
  const [filled, setFilled] = useState(open);
  if (open && !filled) setFilled(true);
  // A window that changed since the panel opened measures the chip afresh, so the fit follows it, back in the first window too.
  const openedIn = useSharedValue(anchor.centreX);
  const windowAt = anchor.centreX;
  useAnimatedReaction(
    () => ({ up: shownOpen.value > 0, now: liveFit }),
    ({ up, now }) => {
      if (!up) openedIn.set(windowAt);
      else if (openedIn.value !== windowAt) openedIn.set(MOVED);
      if (!up || openedIn.value !== windowAt) fit.set(now);
    }
  );
  const held = useDerivedValue(() => ({ ...anchor, fit: fit.value }));
  const [down, setDown] = useState(false);
  const u = anchor.unit;
  const touch = topRowTouch(anchor.scale);
  const mineRow = standings.rows.find((r) => r.mine);
  const glows = (mineRow?.gain ?? 0) > 0;
  const gains = pillGains(standings);

  const counts = standings.rows.map(({ key, before, total, order, beforePlace, place }) => ({ key, before, total, order, beforePlace, place }));
  const [countedJson, setCountedJson] = useState(() => JSON.stringify({ ranks: counts.some((r) => r.before > 0), rows: [] }));
  useAnimatedReaction(
    () => {
      const e = clock.value;
      const reranked = roundRerank(e, ROUND_STEPS) >= 0.5;
      const ranks = counts.some((r) => (reranked ? r.total : r.before) > 0);
      return JSON.stringify({ ranks, rows: counts.map((r) => ({ key: r.key, total: roundRowTotal(e, r, ROUND_STEPS), place: reranked ? r.place : r.beforePlace })) });
    },
    (json, prev) => {
      if (json !== prev) scheduleOnRN(setCountedJson, json);
    }
  );
  /** `ranks`: somebody had points in the standings these places are from, so a place says something. */
  const { ranks, rows: counted }: { ranks: boolean; rows: Pick<PillRow, "key" | "total" | "place">[] } = JSON.parse(countedJson);
  // By key, not by position: the rows re-sort a render before the count over them reports.
  const shownOf = (row: PillRow) => counted.find((c) => c.key === row.key) ?? row;
  const mineShown = mineRow ? shownOf(mineRow) : null;

  useEffect(() => {
    shownOpen.value = withTiming(open ? 1 : 0, {
      duration: motionMs("shift", reduce),
      easing: open ? OPEN_EASING : CLOSE_EASING,
      reduceMotion: ReduceMotion.Never,
    });
  }, [open, reduce, shownOpen]);

  const traceRead = useCallback(() => {
    const box = scorePillBox(shownOpen.value, held.value);
    return { x: box.x, y: box.y, w: box.w, h: box.h, open: shownOpen.value };
  }, [shownOpen, held]);
  useTraceSource("scorePill", traceRead);

  const hitStyle = useAnimatedStyle(() => {
    const hit = scorePillHitBox(shownOpen.value, held.value, touch);
    return boxStyle(hit);
  });
  const pillStyle = useAnimatedStyle(() => {
    const box = scorePillBox(shownOpen.value, held.value);
    const hit = scorePillHitBox(shownOpen.value, held.value, touch);
    return { top: box.y - hit.y, width: box.w, height: box.h, borderRadius: box.radius };
  });
  const liftStyle = useAnimatedStyle(() => ({ opacity: Math.min(1, shownOpen.value) }));
  const glowStyle = useAnimatedStyle(() => ({ opacity: roundGlow(clock.value, glows, ROUND_STEPS) }));
  const shadowOf = ({ offsetY, blur }: { offsetY: number; blur: number }) => ({
    boxShadow: `0px ${SLAB_SIDE * anchor.scale}px 0px ${Enamel.slab.side}, 0px ${offsetY * u}px ${blur * u}px ${PILL_SHADOW.spread * u}px ${SHADOW}`,
  });
  const chipStyle = useAnimatedStyle(() => ({ opacity: scorePillFades(shownOpen.value).chip }));
  // Transparent is not enough: the rows would still be laid out past the pill, over the seat beside it.
  const panelStyle = useAnimatedStyle(() => {
    const panel = scorePillFades(shownOpen.value).panel;
    return { opacity: panel, display: panel > 0 ? "flex" : "none" };
  });
  const headerStyle = useAnimatedStyle(() => ({
    transformOrigin: "top left",
    transform: [{ translateX: PILL_HEADER.x * fit.value * u }, { translateY: PILL_HEADER.y * fit.value * u }, ...evenly(fit.value)],
  }));

  const measured = (word: keyof PillWords) => (e: LayoutChangeEvent) => onWord(word, e.nativeEvent.layout.width);

  const nameOf = (row: PillRow) => standingName(row, standings, t);
  const mine = standings.mine;
  const label = !mine
    ? t("scorePill.standings")
    : ranks
      ? tn("scorePill.a11yLabel", mine.total, { target, position: positionLabel(mine.place, t) })
      : tn("scorePill.a11yLabelUnplaced", mine.total, { target });
  const spokenStandings = standingsSpoken(standings, t, tn);

  /** The panel is drawn at its `fit`, and its words are read at that. */
  const least = LEAST / anchor.fit;
  const small = tableFontSize(PX.small, u, least);
  const k = anchor.scale;
  const other = standings.teams ? standings.rows.find((row) => !row.mine) : undefined;
  const says = pillSays(mineShown ? { ...mineShown, place: ranks ? mineShown.place : null, target, them: other && shownOf(other).total } : undefined, anchor.brief, t);

  return (
    <Animated.View style={[styles.hit, hitStyle]} pointerEvents={away ? "none" : "auto"} {...a11yHidden(away)}>
      <Pressable
        testID="score-pill"
        onPress={onPress}
        onPressIn={() => setDown(true)}
        onPressOut={() => setDown(false)}
        disabled={away}
        accessibilityLabel={label}
        {...a11yState({ role: "button", expanded: open, disabled: away })}
        style={StyleSheet.absoluteFill}
      />
      <Animated.View pointerEvents="none" style={[styles.shadow, shadowOf(PILL_SHADOW.rest), pillStyle]} />
      <Animated.View pointerEvents="none" style={[styles.shadow, shadowOf(PILL_SHADOW.lifted), pillStyle, liftStyle]} />
      <Animated.View testID="score-pill-plate" pointerEvents="none" style={[styles.pill, pillStyle, down && { opacity: Opacity.pressed }]}>
        <Gradient colors={[Enamel.slab.lit, Enamel.slab.foot]} style={StyleSheet.absoluteFill} />
        <Animated.View
          {...a11yHidden()}
          style={[styles.chip, { width: WORDS_ROOM * k, height: anchor.restH - 2 * PILL_BORDER, paddingLeft: (typeof says !== "string" && says.place !== null ? PILL_FACE.padL : PILL_FACE.padR) * k, gap: PILL_FACE.gap * k }, chipStyle]}
        >
          {typeof says !== "string" ? (
            <>
              {says.place !== null && (
                <View style={[styles.badge, { height: PILL_FACE.chipH * k, paddingHorizontal: PILL_FACE.chipPadH * k, borderRadius: PILL_FACE.chipRadius * k }]}>
                  <TableText onLayout={measured("place")} style={[styles.badgeText, { fontSize: tableFontSize(PILL_FACE.place, k) }]}>
                    {says.place}
                  </TableText>
                </View>
              )}
              <TableText testID="score-pill-total" onLayout={measured("total")} style={[styles.total, { fontSize: tableFontSize(PILL_FACE.total, k) }]}>
                {says.total}
                <TableText style={[styles.of, { fontSize: tableFontSize(PILL_FACE.of, k) }]}>{says.of}</TableText>
              </TableText>
            </>
          ) : (
            <TableText onLayout={measured("title")} style={[styles.title, { fontSize: tableFontSize(PILL_FACE.of, k) }]}>
              {says}
            </TableText>
          )}
        </Animated.View>
        <Animated.View testID="score-pill-panel" {...(open ? a11yGroup(spokenStandings) : a11yHidden())} style={[StyleSheet.absoluteFill, panelStyle]}>
          <Animated.View {...a11yHidden()} style={[styles.header, { width: (anchor.openW - 2 * PILL_HEADER.x) * u, gap: PILL_HEADER.between * u }, headerStyle]}>
            <TableText testID="score-pill-race" style={[styles.race, { fontSize: small }]}>
              {pillRace({ target }, t)}
            </TableText>
            <Chevron unit={u} />
          </Animated.View>
          {filled && standings.rows.map((row, pos) => (
            <StandingRowView
              key={row.key}
              row={row}
              shown={shownOf(row)}
              name={nameOf(row)}
              seated={figures[row.key] ?? []}
              openW={anchor.openW}
              gains={gains}
              pos={pos}
              ending={clock}
              fit={fit}
              least={least}
              team={standings.teams ? (row.key as Team) : null}
              unit={u}
            />
          ))}
        </Animated.View>
      </Animated.View>
      <Animated.View testID="score-pill-glow" pointerEvents="none" style={[styles.shadow, styles.glow, { boxShadow: `0px 0px ${GLOW_BLUR * u}px ${GLOW}` }, pillStyle, glowStyle]} />
    </Animated.View>
  );
}, propsEqualExcept({ standings: sameData, figures: sameData }));

function StandingRowView({
  row,
  name,
  seated,
  openW,
  gains,
  pos,
  ending,
  team,
  fit,
  least,
  unit: u,
  shown: { total, place },
}: {
  row: PillRow;
  name: string;
  seated: RowFigures[string];
  openW: number;
  /** Some row of the panel was paid points, which every row then leaves a column to. */
  gains: boolean;
  pos: number;
  ending: SharedValue<number>;
  /** In teams mode, the team the row stands for: its medals are ringed in the team's colour. */
  team: Team | null;
  fit: SharedValue<number>;
  /** What its words are not set under. */
  least: number;
  unit: number;
  shown: { total: number; place: number };
}) {
  const { order, beforePos } = row;
  const { locale } = useTranslation();
  const placed = useAnimatedStyle(() => {
    const at = scorePillRow(beforePos + (pos - beforePos) * roundRerank(ending.value, ROUND_STEPS), u, fit.value);
    return { transformOrigin: "top left", transform: [{ translateX: at.x }, { translateY: at.y }, ...evenly(fit.value)] };
  });
  const popStyle = useAnimatedStyle(() => {
    const pop = roundRowPop(ending.value, order, ROUND_STEPS);
    return { opacity: Math.min(1, pop), transform: [...evenly(GAIN_FROM_SCALE + (1 - GAIN_FROM_SCALE) * pop)] };
  });
  const face = PX.figure * u;
  const ink = row.mine ? styles.mineInk : styles.ink;
  const points = tableFontSize(PX.points, u, least);
  const named = rowNameSet(name, rowNameRoom(seated.length, gains, openW), u, locale, PixelRatio.getFontScale(), least);
  return (
    <Animated.View
      {...a11yHidden()}
      testID="score-pill-row"
      style={[styles.row, { width: (openW - 2 * PILL_ROW.x) * u, height: PILL_ROW.h * u, paddingLeft: PX.padL * u, paddingRight: PX.padR * u, gap: PX.between * u }, placed]}
    >
      {row.mine && <Slab of="ivory" flat k={u} corner={PX.rowRadius} style={StyleSheet.absoluteFill} />}
      <TableText style={[styles.place, ink, { width: PX.place * u, fontSize: tableFontSize(PX.small, u, least) }]}>{place}</TableText>
      {seated.map((who, i) => (
        <Figure key={i} name={who.name} look={who.look} size={face} style={{ marginTop: (face * FIGURE_OVER_MEDAL) / 2, marginLeft: i > 0 ? -(PX.tuck + PX.between) * u : 0 }}>
          {team && <TeamRing team={team} size={face} stroke={TEAM_RING * u} />}
        </Figure>
      ))}
      <View style={[styles.name, { marginLeft: (PX.toName - PX.between) * u }]}>
        {named.lines.map((line, i) => (
          <TableText key={i} testID="score-pill-name" numberOfLines={1} style={[styles.nameLine, ink, { fontSize: named.fontSize, lineHeight: named.lineHeight }]}>
            {line}
          </TableText>
        ))}
      </View>
      {gains && (
        <Animated.View style={popStyle}>
          <TableText style={[styles.points, row.mine ? styles.mineGain : styles.gain, { width: PX.gain * u, fontSize: points }]}>{row.gain > 0 ? `+${row.gain}` : ""}</TableText>
        </Animated.View>
      )}
      <TableText style={[styles.points, ink, { width: PX.total * u, fontSize: points }]}>{total}</TableText>
    </Animated.View>
  );
}

function Chevron({ unit }: { unit: number }) {
  return (
    <Svg width={PILL_HEADER.chevW * unit} height={PX.chevH * unit} viewBox="0 0 7 5" preserveAspectRatio="xMidYMid meet">
      <Path d="M.8 4l2.7-2.6L6.2 4" fill="none" stroke={Enamel.track.ink} strokeWidth={1.2} strokeLinecap="round" />
    </Svg>
  );
}

const styles = StyleSheet.create({
  hit: { position: "absolute", zIndex: Layer.moment },
  shadow: { position: "absolute", left: 0 },
  pill: {
    position: "absolute",
    left: 0,
    overflow: "hidden",
    borderWidth: PILL_BORDER,
    borderColor: Enamel.slab.edge,
    borderTopColor: Enamel.slab.lip,
  },
  chip: { position: "absolute", left: 0, top: 0, flexDirection: "row", alignItems: "center" },
  title: { fontFamily: Font.tableBold, color: TableLook.ivory },
  total: { fontFamily: Font.tableBold, color: TableLook.ivory, fontVariant: ["tabular-nums"] },
  of: { fontFamily: Font.tableSmall, color: withAlpha(TableLook.ivory, 0.7) },
  badge: { justifyContent: "center", backgroundColor: TableLook.ivory },
  badgeText: { fontFamily: Font.tableBold, color: TableLook.onIvory },
  header: { position: "absolute", left: 0, top: 0, flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  race: { fontFamily: Font.tableSmall, color: Enamel.track.ink },
  row: { position: "absolute", left: 0, top: 0, flexDirection: "row", alignItems: "center" },
  ink: { color: Enamel.slab.ink },
  mineInk: { color: Enamel.ivory.ink },
  place: { fontFamily: Font.tableBold, textAlign: "center", fontVariant: ["tabular-nums"] },
  name: { flex: 1 },
  nameLine: { fontFamily: Font.tableBold },
  glow: { borderWidth: 1, borderColor: Colors.accentText },
  points: { fontFamily: Font.tableBold, textAlign: "right", fontVariant: ["tabular-nums"] },
  gain: { color: Colors.accentText },
  mineGain: { color: Enamel.ivory.ink },
});
