import React, { useState } from "react";
import { StyleSheet, View } from "react-native";
import Animated, { useAnimatedReaction, useAnimatedStyle, type SharedValue } from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { tableFontSize } from "@/components/cardFaceModel";
import { stampedWord } from "@/components/impact";
import { feelingOf, type Feeling } from "@/components/parts/feelingModel";
import { botDifficultyOf, type Figure } from "@/components/parts/figureModel";
import { FRAME_TALL } from "@/components/parts/Frame";
import { Portrait, portraitPictures } from "@/components/parts/Portrait";
import { OPPONENT_SIDES, SEAT_AWAY, type FlyDirection, type OpponentSide } from "@/components/seatLayout";
import type { Rect, TableLayout } from "@/components/tableLayout";
import { a11yGroup, a11yHidden, A11yVeil } from "@/lib/a11y";
import { usePrefersReducedMotion } from "@/lib/accessibility";
import type { Player } from "@/lib/game/gameEngine";
import type { PillRow } from "@/lib/game/scorePill";
import { useTranslation } from "@/lib/i18n";
import { positionLabel } from "@/lib/placement";
import { webDeps } from "@/lib/platform";
import { ROUND_STEPS, roundRowPop, roundRowTotal } from "@/lib/timeline/roundEnding";
import { Colors, Enamel, Font, Layer, TableLook, withAlpha, type Team } from "@/lib/theme";
import { TeamDot } from "@/components/TeamMark";
import { vacatedOf } from "@/shared/protocol";
import { MedalFace, medalPictures } from "./medal";
import { SeatAwaySpoken } from "./notices/seatMarks";
import { turnStyle } from "./arrivalModel";
import { PODIUM, podiumAt, podiumClears, podiumGone, podiumLands, podiumPlace, podiumPose, podiumStamp, podiumWords, type PodiumPlace, type PodiumStand } from "./roundPodiumModel";
import { fetchPictures } from "@/lib/pictures";
import { TableText } from "./TableText";
import { boxStyle } from "@/components/boxStyle";
import { Slab } from "@/components/parts/Slab";
import { evenly } from "@/lib/evenly";

/** What a podium of `seats` is drawn from, fetched while the last cards are still being played: by the widest frame it can have on a table with furniture this large. */
export function warmPodium(seats: number, furniture: number, density: number): void {
  fetchPictures([...portraitPictures(PODIUM.frame * PODIUM.lead * furniture, density), ...medalPictures(seats)]);
}

type Middle = { x: number; y: number; w: number };
const middle = ({ x, y, w, h }: Rect): Middle => ({ x: x + w / 2, y: y + h / 2, w });

interface Standing extends PodiumStand {
  name: string;
  look: Figure;
  /** Where they finished, 0 for the winner. */
  order: number;
  /** Partners share theirs. */
  feeling: Feeling;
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

export interface Podium extends Pick<PodiumPlace, "unit" | "note" | "noteUnder"> {
  /** One podium's name against the next's. */
  id: string;
  window: TableLayout["window"];
  standing: Standing[];
  groups: Together[];
  target: number | undefined;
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
  /** What the match is played to. */
  target: number | undefined;
  layout: TableLayout;
  /** The key that takes the table on is there for this viewer. */
  keyed: boolean;
  cloth: Rect;
  /** The score pill's right edge, which a note keeps clear of. */
  noteFrom: number;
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
  const { unit, note, noteUnder, stands, plates } = podiumPlace(layout, i.cloth, members.map((m) => m.length), i.noteFrom, i.keyed);
  const sideOf = (seat: number) => OPPONENT_SIDES.find((side) => i.sides[side]?.seat === seat) ?? null;
  const mineAt = (seat: number) => players[seat].id === i.viewerId;
  return {
    id: [i.finishingOrder.join(), i.rows?.map((r) => `${r.key}${r.total}`).join(), layout.window.width, layout.window.height].join("|"),
    unit,
    note,
    noteUnder,
    target: i.target,
    window: layout.window,
    standing: members.flatMap((group, g) =>
      group.map(({ seat, order }, at) => ({ ...stands[g][at], name: players[seat].name, look: i.looks[seat], order, feeling: feelingOf(g, members.length), side: sideOf(seat), mine: mineAt(seat), reconnecting: !!i.disconnectedSeats[seat] }))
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
    return turnStyle(podiumPose(podiumAt(clock.value, order, still), seat, stand), "medal", seat, seat);
  });
}

/** How far the viewer's own portrait leans on its way up from the foot of the table. */
const LEAN = -7;
/** How far under the window's foot it starts, in its own widths. */
const BELOW = 0.2;

function StandingPortrait({ who, seat, of, clock, window }: { who: Standing; seat: Rect | undefined; of: number; clock: SharedValue<number>; window: TableLayout["window"] }) {
  const still = usePrefersReducedMotion();
  const { frame, medal, order } = who;
  const place = order + 1;
  const stand = middle(frame);
  const from = seat && middle(seat);
  const below = window.height - frame.y + frame.w * BELOW;
  const aside = window.width / 2 - stand.x;
  const comes = useAnimatedStyle(() => {
    const at = podiumAt(clock.value, order, still);
    if (!from) return { opacity: at === 0 ? 0 : 1, transform: [{ translateX: (1 - at) * aside }, { translateY: (1 - at) * below }, { rotate: `${(1 - at) * LEAN}deg` }] };
    return turnStyle(podiumPose(at, from, stand), "portrait", from, stand);
  });
  const stamped = useAnimatedStyle(() => {
    const { opacity, scale } = stampedWord(podiumStamp(clock.value, order, still));
    return { opacity, transform: [...evenly(scale)] };
  });
  return (
    <Animated.View testID="podium-portrait" style={[styles.at, { left: frame.x, top: frame.y, width: frame.w, height: frame.w * FRAME_TALL }, comes]}>
      <View style={who.reconnecting && styles.dim}>
        <Portrait name={who.name} look={who.look} difficulty={botDifficultyOf(who.name)} w={frame.w} takes={{ feeling: who.feeling, clock, from: podiumLands(order) }} />
      </View>
      <Animated.View style={[styles.at, { left: medal.x - frame.x, top: medal.y - frame.y }, stamped]}>
        <MedalFace testID={who.mine && place < of ? "round-result-trophy" : "podium-medal"} place={place} seats={of} size={medal.w} />
      </Animated.View>
    </Animated.View>
  );
}

function Points({ row, target, order, mine, unit: u, clock }: { row: PillRow; target: number | undefined; order: number; mine: boolean; unit: number; clock: SharedValue<number> }) {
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
    return { opacity: Math.min(1, k), transform: [...evenly(k)] };
  });
  const h = PODIUM.plate.points * u;
  const small = [styles.number, mine ? styles.mineInk : styles.ink, { fontSize: tableFontSize(PODIUM.total, u), lineHeight: h }];
  return (
    <View style={[styles.points, { height: h, gap: GAP * u }]}>
      <Animated.View style={pop}>
        <TableText testID={mine ? "round-result-gain" : "podium-gain"} style={[styles.number, mine ? styles.mineInk : after === before ? styles.nothing : styles.gain, { fontSize: tableFontSize(PODIUM.gain, u), lineHeight: h }]}>{`+${total - before}`}</TableText>
      </Animated.View>
      <View style={styles.sum}>
        <TableText testID={mine ? "round-result-total" : "podium-total"} style={small}>{`${total}`}</TableText>
        {target !== undefined && <TableText style={small}>{`/${target}`}</TableText>}
      </View>
    </View>
  );
}

const GAP = 7;
const DOT = 9;
/** How much of white a gain of nothing is written in. */
const NOTHING = 0.8;

function Plate({ group, target, unit: u, clock }: { group: Together; target: number | undefined; unit: number; clock: SharedValue<number> }) {
  const still = usePrefersReducedMotion();
  const { t, tn } = useTranslation();
  const { plate: at, order, orders, mine, team, names, row, away } = group;
  const places = orders.map((o) => positionLabel(o + 1, t)).join(" · ");
  const spoken = [names, team && t("lobby.team", { team }), t("seat.finishedA11yLabel", { position: places }), row && tn("gameTable.roundPointsA11yLabel", row.gain, { total: row.total })].filter(Boolean).join(". ");
  const shown = useAnimatedStyle(() => ({ opacity: podiumWords(clock.value, order, still) }));
  const { plate } = PODIUM;
  return (
    <Animated.View testID={mine ? "podium-mine" : "podium-plate"} style={[styles.at, { ...boxStyle(at), paddingVertical: plate.padY * u, paddingHorizontal: (plate.wide / 3) * u }, shown]}>
      {mine && <Slab of="ivory" k={u} corner={plate.radius} style={StyleSheet.absoluteFill} />}
      <View {...a11yGroup(spoken)}>
        <View {...a11yHidden()}>
          <View style={[styles.names, { height: plate.name * u, gap: GAP * u }]}>
            {team && <TeamDot team={team} size={DOT * u} />}
            <TableText numberOfLines={1} style={[styles.name, mine ? styles.mineInk : styles.ink, { fontSize: tableFontSize(PODIUM.name, u) }]}>
              {names}
            </TableText>
          </View>
          {row && <Points row={row} target={target} order={order} mine={mine} unit={u} clock={clock} />}
        </View>
      </View>
      {away && <SeatAwaySpoken username={away.username} returning={away.clock !== undefined} />}
    </Animated.View>
  );
}

/** The end of a round: everybody in the frame of the menu's cards on the table's middle, with the medal of their place and their points. `watched`: the seat a spectator watches from, where a player has only a hand. */
export function RoundPodium({ podium, seats, watched, clock, veil }: { podium: Podium; seats: TableLayout["seats"]; watched?: Rect; clock: SharedValue<number>; veil: ReturnType<typeof a11yHidden> }) {
  const { standing, groups, target, unit, window } = podium;
  return (
    <View testID="round-podium" pointerEvents="none" {...veil} style={[StyleSheet.absoluteFill, styles.podium]}>
      <A11yVeil veil={veil}>
        {groups.map((group) => (
          <Plate key={group.key} group={group} target={target} unit={unit} clock={clock} />
        ))}
      </A11yVeil>
      {standing.map((who) => (
        <StandingPortrait key={who.order} who={who} seat={who.side ? seats[who.side] : watched} of={standing.length} clock={clock} window={window} />
      ))}
    </View>
  );
}

/** Each side's player as they stand on the podium, the viewer's own side `bottom`. */
export type Stands = Partial<Record<FlyDirection, Rect>>;
export function standsOf(podium: Podium): Stands {
  return Object.fromEntries(podium.standing.map((who) => [who.side ?? "bottom", who.frame]));
}

/** The podium's own frame of a seat, for the seat to turn over into; no side is the viewer's own. */
export function seatOutOf(podium: Podium | null, side: OpponentSide | null, clock: SharedValue<number>): SeatOut | undefined {
  const who = podium?.standing.find((s) => s.side === side);
  return who && { clock, order: who.order, stand: who.frame };
}

const styles = StyleSheet.create({
  podium: { zIndex: Layer.moment, overflow: "hidden" },
  at: { position: "absolute", justifyContent: "center" },
  names: { flexDirection: "row", alignItems: "center", justifyContent: "center" },
  name: { flexShrink: 1, fontFamily: Font.tableBold, textAlign: "center" },
  dim: { opacity: SEAT_AWAY },
  points: { flexDirection: "row", alignItems: "center", justifyContent: "center" },
  sum: { flexDirection: "row" },
  number: { fontFamily: Font.tableBold, fontVariant: ["tabular-nums"] },
  ink: { color: TableLook.ivory },
  mineInk: { color: Enamel.ivory.ink },
  gain: { color: Colors.accentTextBright },
  nothing: { color: withAlpha(Colors.white, NOTHING) },
});
