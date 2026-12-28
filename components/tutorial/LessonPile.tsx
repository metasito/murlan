import React from "react";
import { StyleSheet, View } from "react-native";
import type { SharedValue } from "react-native-reanimated";
import { boxStyle } from "@/components/boxStyle";
import type { CardFrom } from "@/components/flightPose";
import { arrangeOpponents } from "@/components/seatLayout";
import { PileLayer, usePileFlight } from "@/components/table/pile";
import { useTableTimeline } from "@/components/table/tableTimeline";
import type { HandPoses } from "@/components/table/useCardRects";
import type { LandingSignal } from "@/components/table/useFlightClock";
import { PILE_MIN_H, type TableLayout } from "@/components/tableLayout";
import { a11yGroup, a11yHidden } from "@/lib/a11y";
import type { Combination, LastMove, Player } from "@/lib/game/gameEngine";
import { Layer } from "@/lib/theme";

const VIEWER = 0;
/** The seat a table of four has at the viewer's left. */
export const LEFT = 3;
const NO_POSES: HandPoses = new Map();
const silent = () => {};

/** What lies on the cloth now. */
export interface Felt {
  /** The play on top, or none: the one there was has been passed on, and goes to who made it. */
  combo: Combination | null;
  by: "player" | "dea";
  /** Grows with every move of the lesson. */
  seq: number;
  /** How Dea's play is said. */
  label?: string;
}

/** The game's own pile under the lesson's round. */
export function LessonPile({ table, opponent, held, felt, origins, landing: signal }: {
  table: TableLayout;
  opponent: Player;
  held: number;
  felt: Felt;
  /** Where each card of the hand stands, from the pile's middle. */
  origins: ReadonlyMap<string, CardFrom>;
  /** Told of each play as it touches the cloth. */
  landing: SharedValue<LandingSignal>;
}) {
  const players = Array.from({ length: LEFT + 1 }, (_, seat) => ({ ...opponent, id: `${opponent.id}_${seat}`, handCount: held }));
  const timeline = useTableTimeline();
  const by = felt.by === "player" ? VIEWER : LEFT;
  const lastMove: LastMove = felt.seq === 0 ? { seq: 0, kind: "deal" } : felt.combo ? { seq: felt.seq, kind: "play", seat: by } : { seq: felt.seq, kind: "pass", seat: LEFT - by, closedTrick: true };
  const { trick, flights, endSweep, onFlightStart, onFlightContact, onFlightDone, onFlightClock } = usePileFlight({
    layout: table,
    seating: { viewerSeat: VIEWER, players, opponents: arrangeOpponents(players, VIEWER) },
    lastPlayedCombination: felt.combo,
    lastPlayedBy: by,
    lastMove,
    roundOver: false,
    matchOver: false,
    viewerWon: false,
    timeline,
    playTrickStart: silent,
    handOrigins: { current: origins },
    handPoses: NO_POSES,
    roomW: table.frame.fieldRoomW,
    catchUp: false,
    winner: -1,
    restored: false,
  });
  const { x, y } = table.anchors.pile;
  const w = table.frame.fieldRoomW;
  return (
    <View
      pointerEvents="none"
      style={[styles.pile, boxStyle({ x: x - w / 2, y: y - PILE_MIN_H / 2, w, h: PILE_MIN_H }), flights.length > 0 && styles.inTheAir]}
      {...(felt.label ? a11yGroup(felt.label) : a11yHidden())}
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
