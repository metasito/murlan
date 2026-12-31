import React, { useState, type ComponentProps, type ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import Animated, { useAnimatedReaction, type SharedValue } from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { boxStyle } from "@/components/boxStyle";
import { tableFontSize } from "@/components/cardFaceModel";
import { LEAST } from "@/components/nameFit";
import type { Figure } from "@/components/parts/figureModel";
import { FRAME_TALL } from "@/components/parts/Frame";
import { Portrait, type Takes } from "@/components/parts/Portrait";
import { Slab } from "@/components/parts/Slab";
import type { Rect } from "@/components/tableLayout";
import { SEAT_AWAY } from "@/components/seatLayout";
import { TeamDot } from "@/components/TeamMark";
import type { BotDifficulty } from "@/lib/game/gameEngine";
import { webDeps } from "@/lib/platform";
import { roundRowTotal, type CountSteps } from "@/lib/timeline/roundEnding";
import { Colors, Enamel, Font, TableLook, withAlpha, type Team } from "@/lib/theme";
import { MedalFace } from "./medal";
import { NAME, PODIUM, type NameSet, type PodiumStand } from "./roundPodiumModel";
import { TableText } from "./TableText";

type Moves = ComponentProps<typeof Animated.View>["style"];

/** One player where a round or a match ends: in the frame of the menu's cards, with the medal of their place on its foot. */
export function Stand({ testID, medalID, name, look, difficulty, at: { frame, medal }, place, of, takes, comes, stamped, dim = false, figureStyle, behind, over }: {
  testID: string;
  medalID: string;
  name: string;
  look: Figure;
  difficulty?: BotDifficulty;
  at: PodiumStand;
  place: number;
  /** How many places there are. */
  of: number;
  takes?: Takes;
  comes: Moves;
  stamped: Moves;
  dim?: boolean;
  figureStyle?: object;
  behind?: ReactNode;
  over?: ReactNode;
}) {
  return (
    <Animated.View testID={testID} style={[styles.at, { left: frame.x, top: frame.y, width: frame.w, height: frame.w * FRAME_TALL }, comes]}>
      {behind}
      <View style={dim && styles.dim}>
        <Portrait name={name} look={look} difficulty={difficulty} w={frame.w} mood="calm" takes={takes} figureStyle={figureStyle} />
      </View>
      {over}
      <Animated.View style={[styles.at, { left: medal.x - frame.x, top: medal.y - frame.y }, stamped]}>
        <MedalFace testID={medalID} place={place} seats={of} size={medal.w} />
      </Animated.View>
    </Animated.View>
  );
}

const asSaid = (said: ReactNode): ReactNode => said;

/** What stands under one player, or under partners: who they are over their points. */
export function StandPlate({ testID, nameID, at, unit: u, mine, team, names: { size, lines, tall }, shown, children, wrap = asSaid, after }: {
  testID: string;
  nameID?: string;
  at: Rect;
  unit: number;
  mine: boolean;
  team?: Team;
  names: NameSet;
  shown: Moves;
  /** Its points. */
  children: ReactNode;
  /** Round what it says, for one that is read out. */
  wrap?: (said: ReactNode) => ReactNode;
  after?: ReactNode;
}) {
  const { plate } = PODIUM;
  return (
    <Animated.View testID={testID} style={[styles.at, { ...boxStyle(at), paddingVertical: plate.padY * u, paddingHorizontal: (plate.wide / 3) * u }, shown]}>
      {mine && <Slab of="ivory" k={u} corner={plate.radius} style={StyleSheet.absoluteFill} />}
      {wrap(
        <>
          <View style={[styles.names, { height: tall, gap: NAME.apart * u }]}>
            {team && <TeamDot team={team} size={NAME.dot * u} />}
            <View style={styles.lines}>
              {lines.map((name, i) => (
                <TableText key={i} testID={nameID ?? "stand-name-line"} numberOfLines={1} style={[styles.name, mine ? styles.mineInk : styles.ink, { fontSize: size, lineHeight: size * NAME.lead }]}>
                  {name}
                </TableText>
              ))}
            </View>
          </View>
          {children}
        </>
      )}
      {after}
    </Animated.View>
  );
}

/** What the round gave, and what that makes: the first of the two large where a round ends, the second where the match does. */
export function StandPoints({ row: { before, total: after }, order, steps, clock, pop, mine, unit: u, target, final = false, gains = true, gainID, totalID }: {
  row: { before: number; total: number };
  order: number;
  steps: CountSteps;
  clock: SharedValue<number>;
  /** How the gain comes in. */
  pop: Moves;
  mine: boolean;
  unit: number;
  target?: number;
  final?: boolean;
  gains?: boolean;
  gainID: string;
  totalID: string;
}) {
  const [total, setTotal] = useState(before);
  useAnimatedReaction(
    () => roundRowTotal(final ? Math.max(0, clock.value) : clock.value, { before, total: after, order }, steps),
    (now, was) => {
      if (now !== was) scheduleOnRN(setTotal, now);
    },
    webDeps([clock, before, after, order, steps, final])
  );
  const h = PODIUM.plate.points * u;
  const large = { fontSize: tableFontSize(PODIUM.gain, u, LEAST), lineHeight: h };
  const small = { fontSize: tableFontSize(PODIUM.total, u, LEAST), lineHeight: h };
  const ink = mine ? styles.mineInk : styles.ink;
  return (
    <View style={[styles.points, { height: h, gap: NAME.apart * u }]}>
      {gains && (
        <Animated.View style={pop}>
          <TableText testID={gainID} style={[styles.number, mine ? styles.mineInk : after === before ? styles.nothing : styles.gain, final ? small : large]}>{`+${final ? after - before : total - before}`}</TableText>
        </Animated.View>
      )}
      <View style={styles.sum}>
        <TableText testID={totalID} style={[styles.number, ink, final ? large : small]}>{`${total}`}</TableText>
        {target !== undefined && <TableText style={[styles.number, ink, small]}>{`/${target}`}</TableText>}
      </View>
    </View>
  );
}

/** How much of white a gain of nothing is written in. */
const NOTHING = 0.8;

const styles = StyleSheet.create({
  at: { position: "absolute", justifyContent: "center" },
  names: { flexDirection: "row", alignItems: "center", justifyContent: "center" },
  lines: { flexShrink: 1 },
  name: { fontFamily: Font.tableBold, textAlign: "center" },
  dim: { opacity: SEAT_AWAY },
  points: { flexDirection: "row", alignItems: "center", justifyContent: "center" },
  sum: { flexDirection: "row" },
  number: { fontFamily: Font.tableBold, fontVariant: ["tabular-nums"] },
  ink: { color: TableLook.ivory },
  mineInk: { color: Enamel.ivory.ink },
  gain: { color: Colors.accentTextBright },
  nothing: { color: withAlpha(Colors.white, NOTHING) },
});
