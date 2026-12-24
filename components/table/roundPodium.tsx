import React, { useState } from "react";
import { Image, Platform, StyleSheet, View } from "react-native";
import { Asset } from "expo-asset";
import { LinearGradient } from "expo-linear-gradient";
import Animated, { useAnimatedReaction, useAnimatedStyle, type SharedValue } from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { tableFontSize } from "@/components/cardFaceModel";
import { stampedWord } from "@/components/impact";
import { botDifficultyOf, type Figure } from "@/components/parts/figureModel";
import { FRAME_TALL, framePictures } from "@/components/parts/Frame";
import { Portrait, portraitPictures } from "@/components/parts/Portrait";
import { SEAT_AWAY, type FlyDirection, type OpponentSide } from "@/components/seatLayout";
import type { Rect, TableLayout } from "@/components/tableLayout";
import { a11yGroup, a11yHidden, A11yVeil } from "@/lib/a11y";
import { usePrefersReducedMotion } from "@/lib/accessibility";
import type { Player } from "@/lib/game/gameEngine";
import type { PillRow } from "@/lib/game/scorePill";
import { useTranslation } from "@/lib/i18n";
import { positionLabel } from "@/lib/placement";
import { webDeps } from "@/lib/platform";
import { ROUND_STEPS, roundRowPop, roundRowTotal } from "@/lib/timeline/roundEnding";
import { Colors, Enamel, Font, Layer, TableLook, TeamColor, type Team } from "@/lib/theme";
import { vacatedOf } from "@/shared/protocol";
import { medalPicture, medalPictures } from "./medal";
import { ReconnectingMark, VacatedMark } from "./notices/seatMarks";
import { PODIUM, podiumAt, podiumClears, podiumGone, podiumPlace, podiumPose, podiumStamp, podiumWords, type PodiumPlace, type PodiumStand } from "./roundPodiumModel";
import { TableText } from "./TableText";

/** What a podium of `seats` is drawn from, fetched while the last cards are still being played. */
export function warmPodium(seats: number): void {
  // A phone's app holds its pictures.
  if (Platform.OS !== "web") return;
  for (const picture of [...framePictures(), ...portraitPictures(), ...medalPictures(seats)]) Image.prefetch(Asset.fromModule(picture).uri).catch(() => {});
}

type Middle = { x: number; y: number; w: number };
const middle = ({ x, y, w, h }: Rect): Middle => ({ x: x + w / 2, y: y + h / 2, w });

interface Standing extends PodiumStand {
  name: string;
  look: Figure;
  /** Where they finished, 0 for the winner. */
  order: number;
  side: OpponentSide | null;
  mine: boolean;
  reconnecting: boolean;
}

/** One of a group is not at the table, as their seat would say. */
type Away = { username: string; clock?: { seconds: number; resetKey: string } };

interface Together {
  key: string;
  names: string;
  mine: boolean;
  team?: Team;
  row?: PillRow;
  /** Where its players finished, 0 for the winner; its points count as the last of them stands. */
  orders: number[];
  order: number;
  away?: Away;
  plate: Rect;
}

export interface Podium extends Pick<PodiumPlace, "unit" | "line" | "note"> {
  /** One podium's name against the next's. */
  id: string;
  window: TableLayout["window"];
  standing: Standing[];
  groups: Together[];
}

/** A round just finished. */
interface Finished {
  players: readonly Player[];
  looks: readonly Figure[];
  finishingOrder: readonly string[];
  sides: Partial<Record<OpponentSide, { seat: number } | null>>;
  viewerId: string | undefined;
  teams: boolean;
  rows: readonly PillRow[] | undefined;
  layout: TableLayout;
  cloth: Rect;
  /** The score pill's left edge, which a note stands short of. */
  noteTo: number;
  you: string;
  disconnectedSeats: Record<number, Away["clock"]>;
}

/** Its players as they stand on the table: one by one in finishing order, partners side by side. */
function podiumOf(i: Finished): Podium {
  const { players, layout } = i;
  const finished = i.finishingOrder.flatMap((id, order) => {
    const seat = players.findIndex((p) => p.id === id);
    return seat < 0 ? [] : [{ seat, order, key: i.teams ? (players[seat].team ?? id) : id }];
  });
  const keys = [...new Set(finished.map((f) => f.key))];
  const members = keys.map((key) => finished.filter((f) => f.key === key));
  const { unit, line, note, stands, plates } = podiumPlace(layout, i.cloth, members.map((m) => m.length), i.noteTo);
  const sideOf = (seat: number) => (["top", "left", "right"] as const).find((side) => i.sides[side]?.seat === seat) ?? null;
  const mineAt = (seat: number) => players[seat].id === i.viewerId;
  return {
    id: [i.finishingOrder.join(), i.rows?.map((r) => `${r.key}${r.total}`).join(), layout.window.width, layout.window.height].join("|"),
    unit,
    line,
    note,
    window: layout.window,
    standing: members.flatMap((group, g) =>
      group.map(({ seat, order }, at) => ({ ...stands[g][at], name: players[seat].name, look: i.looks[seat], order, side: sideOf(seat), mine: mineAt(seat), reconnecting: !!i.disconnectedSeats[seat] }))
    ),
    groups: members.map((group, g) => ({
      key: keys[g],
      names: group.map(({ seat }) => (mineAt(seat) ? i.you : players[seat].name)).join(" · "),
      mine: group.some(({ seat }) => mineAt(seat)),
      team: i.teams ? players[group[0].seat].team : undefined,
      row: i.rows?.find((r) => r.key === keys[g]),
      orders: group.map((m) => m.order),
      order: Math.max(...group.map((m) => m.order)),
      away: group.flatMap(({ seat }) => (i.disconnectedSeats[seat] || vacatedOf(players[seat]) ? [{ username: players[seat].name, clock: i.disconnectedSeats[seat] }] : []))[0],
      plate: plates[g],
    })),
  };
}

/** The podium of a round that has ended, `finished`, and the one on show: its own, and the last one's until everybody is back in their seat; none where the ending is `elsewhere`. */
export function usePodium(finished: Finished | null, clock: SharedValue<number>, elsewhere: boolean): { now: Podium | null; shown: Podium | null } {
  const now = finished && podiumOf(finished);
  const [last, setLast] = useState(now);
  const [up, setUp] = useState(false);
  if (now && now.id !== last?.id) setLast(now);
  const gone = podiumGone(last?.standing.length ?? 0, usePrefersReducedMotion());
  useAnimatedReaction(
    () => clock.value >= 0 && clock.value < gone,
    (running, was) => {
      if (running !== was) scheduleOnRN(setUp, running);
    },
    webDeps([clock, gone])
  );
  return { now, shown: up && !elsewhere ? (now ?? last) : null };
}

/** What stands where the podium comes, sliding `down` out of its way; at rest while there is no `podium`. */
export function useMakesWay(podium: boolean, clock: SharedValue<number>, down: number) {
  return useAnimatedStyle(() => ({ transform: [{ translateY: podium ? podiumClears(clock.value) * down : 0 }] }));
}

export interface SeatOut {
  clock: SharedValue<number>;
  order: number;
  stand: Rect;
}

/** A seat whose player stands on the podium: it turns over into the portrait, and back out of it. */
export function useSeatOut(out: SeatOut | undefined, at: Rect) {
  const still = usePrefersReducedMotion();
  const clock = out?.clock;
  const order = out?.order ?? 0;
  const seat = middle(at);
  const stand = out ? middle(out.stand) : seat;
  return useAnimatedStyle(() => {
    if (!clock) return {};
    const { dx, dy, medal, turn, seated } = podiumPose(podiumAt(clock.value, order, still), seat, stand);
    return { opacity: seated ? 1 : 0, transform: [{ translateX: dx }, { translateY: dy }, { perspective: seat.w * TURN_PERSPECTIVE }, { rotateY: `${turn}deg` }, { scale: medal }] };
  });
}

const TURN_PERSPECTIVE = 7;
/** How far the viewer's own portrait leans on its way up from the foot of the table. */
const LEAN = -7;
/** How far under the window's foot it starts, in its own widths. */
const BELOW = 0.2;

function StandingPortrait({ who, seat, of, clock, window }: { who: Standing; seat: Rect | null; of: number; clock: SharedValue<number>; window: TableLayout["window"] }) {
  const still = usePrefersReducedMotion();
  const { frame, medal, order } = who;
  const stand = middle(frame);
  const from = seat && middle(seat);
  const below = window.height - frame.y + frame.w * BELOW;
  const aside = window.width / 2 - stand.x;
  const comes = useAnimatedStyle(() => {
    const at = podiumAt(clock.value, order, still);
    if (!from) return { opacity: at === 0 ? 0 : 1, transform: [{ translateX: (1 - at) * aside }, { translateY: (1 - at) * below }, { rotate: `${(1 - at) * LEAN}deg` }] };
    const { dx, dy, portrait, turn, seated } = podiumPose(at, from, stand);
    return {
      opacity: seated ? 0 : 1,
      transform: [
        { translateX: from.x + dx - stand.x },
        { translateY: from.y + dy - stand.y },
        { perspective: stand.w * TURN_PERSPECTIVE },
        { rotateY: `${turn}deg` },
        { scale: portrait },
      ],
    };
  });
  const stamped = useAnimatedStyle(() => {
    const { opacity, scale } = stampedWord(podiumStamp(clock.value, order, still));
    return { opacity, transform: [{ scale }] };
  });
  const place = order + 1;
  return (
    <Animated.View testID="podium-portrait" style={[styles.at, { left: frame.x, top: frame.y, width: frame.w, height: frame.w * FRAME_TALL }, comes]}>
      <View style={who.reconnecting && styles.dim}>
        <Portrait name={who.name} look={who.look} difficulty={botDifficultyOf(who.name)} w={frame.w} />
      </View>
      <Animated.View style={[styles.at, { left: medal.x - frame.x, top: medal.y - frame.y }, stamped]}>
        <Image testID={who.mine && place < of ? "round-result-trophy" : "podium-medal"} source={medalPicture(place, of)} resizeMode="contain" fadeDuration={0} style={{ width: medal.w, height: medal.h }} />
      </Animated.View>
    </Animated.View>
  );
}

function Points({ row, order, mine, unit: u, clock }: { row: PillRow; order: number; mine: boolean; unit: number; clock: SharedValue<number> }) {
  const { before, total: after } = row;
  const [total, setTotal] = useState(before);
  useAnimatedReaction(
    () => roundRowTotal(clock.value, { before, total: after, order }, ROUND_STEPS),
    (now, was) => {
      if (now !== was) scheduleOnRN(setTotal, now);
    },
    webDeps([clock, before, after, order])
  );
  const pop = useAnimatedStyle(() => {
    const k = roundRowPop(clock.value, order, ROUND_STEPS);
    return { opacity: Math.min(1, k), transform: [{ scale: k }] };
  });
  const h = PODIUM.plate.points * u;
  return (
    <View style={[styles.points, { height: h, gap: GAP * u }]}>
      <TableText testID={mine ? "round-result-total" : "podium-total"} style={[styles.number, mine ? styles.mineInk : styles.ink, { fontSize: tableFontSize(PODIUM.total, u), lineHeight: h }]}>{`${total}`}</TableText>
      {after > before && <Animated.View style={pop}>
        <TableText testID={mine ? "round-result-gain" : "podium-gain"} style={[styles.number, mine ? styles.mineInk : styles.gain, { fontSize: tableFontSize(PODIUM.gain, u), lineHeight: h }]}>{`+${total - before}`}</TableText>
      </Animated.View>}
    </View>
  );
}

const GAP = 7;
const DOT = 9;

function Plate({ group, unit: u, clock }: { group: Together; unit: number; clock: SharedValue<number> }) {
  const still = usePrefersReducedMotion();
  const { t, tn } = useTranslation();
  const { plate: at, order, orders, mine, team, names, row, away } = group;
  const places = orders.map((o) => positionLabel(o + 1, t)).join(" · ");
  const spoken = [names, t("seat.finishedA11yLabel", { position: places }), row && tn("gameTable.roundPointsA11yLabel", row.gain, { total: row.total })].filter(Boolean).join(". ");
  const shown = useAnimatedStyle(() => ({ opacity: podiumWords(clock.value, order, still) }));
  const { plate } = PODIUM;
  return (
    <Animated.View testID={mine ? "podium-mine" : "podium-plate"} style={[styles.at, { left: at.x, top: at.y, width: at.w, height: at.h, paddingVertical: plate.padY * u, paddingHorizontal: (plate.wide / 3) * u }, shown]}>
      {mine && <LinearGradient colors={[Enamel.ivory.lit, Enamel.ivory.foot]} style={[StyleSheet.absoluteFill, { borderRadius: plate.radius * u, boxShadow: `0px ${SIDE * u}px 0px ${Enamel.ivory.side}` }]} />}
      <View {...a11yGroup(spoken)}>
        <View {...a11yHidden()}>
          <View style={[styles.names, { height: plate.name * u, gap: GAP * u }]}>
            {!away && team && <View style={{ width: DOT * u, height: DOT * u, borderRadius: (DOT * u) / 2, backgroundColor: TeamColor[team] }} />}
            {!away && (
              <TableText numberOfLines={1} style={[styles.name, mine ? styles.mineInk : styles.ink, { fontSize: tableFontSize(PODIUM.name, u) }]}>
                {names}
              </TableText>
            )}
          </View>
          {row && <Points row={row} order={order} mine={mine} unit={u} clock={clock} />}
        </View>
      </View>
      {away && (
        <View style={[styles.away, { top: plate.padY * u, height: plate.name * u }]}>
          {away.clock ? <ReconnectingMark {...away.clock} scale={u} room={at.w} /> : <VacatedMark username={away.username} scale={u} room={at.w} />}
        </View>
      )}
    </Animated.View>
  );
}

const SIDE = 3;

/** The end of a round: everybody in the frame of the menu's cards on the table's middle, with the medal of their place and their points. */
export function RoundPodium({ podium, seats, clock, veil }: { podium: Podium; seats: TableLayout["seats"]; clock: SharedValue<number>; veil: ReturnType<typeof a11yHidden> }) {
  const { standing, groups, unit, window } = podium;
  return (
    <View testID="round-podium" pointerEvents="none" {...veil} style={[StyleSheet.absoluteFill, styles.podium]}>
      <A11yVeil veil={veil}>
        {groups.map((group) => (
          <Plate key={group.key} group={group} unit={unit} clock={clock} />
        ))}
      </A11yVeil>
      {standing.map((who) => (
        <StandingPortrait key={who.order} who={who} seat={who.side && seats[who.side]} of={standing.length} clock={clock} window={window} />
      ))}
    </View>
  );
}

/** Each side's player as they stand on the podium, the viewer's own side `bottom`. */
export type Stands = Partial<Record<FlyDirection, Rect>>;
export function standsOf(podium: Podium): Stands {
  return Object.fromEntries(podium.standing.map((who) => [who.side ?? "bottom", who.frame]));
}

/** The podium's own frame of a seat, for the seat to turn over into. */
export function seatOutOf(podium: Podium | null, side: OpponentSide, clock: SharedValue<number>): SeatOut | undefined {
  const who = podium?.standing.find((s) => s.side === side);
  return who && { clock, order: who.order, stand: who.frame };
}

const styles = StyleSheet.create({
  podium: { zIndex: Layer.moment, overflow: "hidden" },
  at: { position: "absolute" },
  names: { flexDirection: "row", alignItems: "center", justifyContent: "center" },
  name: { flexShrink: 1, fontFamily: Font.tableBold, textAlign: "center" },
  away: { position: "absolute", left: 0, right: 0, alignItems: "center", justifyContent: "center" },
  dim: { opacity: SEAT_AWAY },
  points: { flexDirection: "row", alignItems: "center", justifyContent: "center" },
  number: { fontFamily: Font.tableBold, fontVariant: ["tabular-nums"] },
  ink: { color: TableLook.ivory },
  mineInk: { color: Enamel.ivory.ink },
  gain: { color: Colors.accentTextBright },
});
