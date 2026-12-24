import React, { useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";
import { useSharedValue, withTiming } from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { boxStyle } from "@/components/boxStyle";
import type { CardFrom } from "@/components/flightPose";
import { arrangeOpponents } from "@/components/seatLayout";
import { PileLayer, usePileFlight } from "@/components/table/pile";
import { useTableTimeline } from "@/components/table/tableTimeline";
import type { HandPoses } from "@/components/table/useCardRects";
import { NO_LANDING } from "@/components/table/useFlightClock";
import { PILE_MIN_H, type TableLayout } from "@/components/tableLayout";
import { a11yGroup, a11yHidden } from "@/lib/a11y";
import { usePrefersReducedMotion } from "@/lib/accessibility";
import { buildCombination, type Card, type Combination, type LastMove, type Player } from "@/lib/game/gameEngine";
import { useOwnedValue } from "@/lib/motion";
import { Layer, Motion } from "@/lib/theme";

const VIEWER = 0;
/** The seat a table of four has at the viewer's left. */
const LEFT = 3;
const NOBODY_PASSES: LastMove = { seq: 0, kind: "deal" };
const NO_POSES: HandPoses = new Map();
const silent = () => {};

/** The game's own pile for one step: the opponent's cards are thrown onto it once the step has come in, and the answer onto them. */
export function LessonPile({ table, opponent, held, toBeat, played, origins }: {
  table: TableLayout;
  opponent: Player;
  held: number;
  /** What the opponent has played, and how that is said. */
  toBeat?: { play: Combination; label: string };
  played?: readonly Card[];
  /** Where each card of the hand stands, from the pile's middle. */
  origins: ReadonlyMap<string, CardFrom>;
}) {
  const reduceMotion = usePrefersReducedMotion();
  const [thrown, setThrown] = useState(reduceMotion);
  const comesIn = useOwnedValue(0);
  useEffect(() => {
    comesIn.set(withTiming(1, { duration: Motion.duration.travel }, (finished) => {
      if (finished) scheduleOnRN(setThrown, true);
    }));
  }, [comesIn]);
  const players = Array.from({ length: LEFT + 1 }, (_, seat) => ({ ...opponent, id: `${opponent.id}_${seat}`, handCount: held }));
  const signal = useSharedValue(NO_LANDING);
  const timeline = useTableTimeline();
  const { trick, flights, endSweep, onFlightStart, onFlightContact, onFlightDone, onFlightClock } = usePileFlight({
    layout: table,
    seating: { viewerSeat: VIEWER, players, opponents: arrangeOpponents(players, VIEWER) },
    lastPlayedCombination: played ? buildCombination([...played]) : thrown && toBeat ? toBeat.play : null,
    lastPlayedBy: played ? VIEWER : LEFT,
    lastMove: NOBODY_PASSES,
    roundOver: false,
    matchOver: false,
    viewerWon: false,
    timeline,
    playTrickStart: silent,
    handOrigins: { current: origins },
    handPoses: NO_POSES,
    roomW: table.frame.fieldRoomW,
    catchUp: false,
    restored: false,
  });
  const { x, y } = table.anchors.pile;
  const w = table.frame.fieldRoomW;
  return (
    <View
      pointerEvents="none"
      style={[styles.pile, boxStyle({ x: x - w / 2, y: y - PILE_MIN_H / 2, w, h: PILE_MIN_H }), flights.length > 0 && styles.inTheAir]}
      {...(toBeat ? a11yGroup(toBeat.label) : a11yHidden())}
    >
      <PileLayer
        trick={trick}
        flights={flights}
        signal={signal}
        onFlightStart={onFlightStart}
        onFlightContact={onFlightContact}
        onFlightEnd={onFlightDone}
        onFlightClock={onFlightClock}
        onSweepEnd={endSweep}
        trickWinner={null}
        roomW={w}
        scale={table.scale}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  pile: { position: "absolute", alignItems: "center", justifyContent: "center" },
  /** Over the hand it leaves, as at the table. */
  inTheAir: { zIndex: Layer.moment },
});
