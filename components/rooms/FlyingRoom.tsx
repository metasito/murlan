import React, { useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";
import type { HomeMode } from "@/components/homeMenuModel";
import type { Flight } from "@/components/parts/camera";
import type { RoomDraft } from "@/components/rooms/flightPlan";
import { HubRoom } from "@/components/rooms/HubRoom";
import { FIRST_QUICK_MODE } from "@/components/rooms/quickModes";
import { QuickRoom } from "@/components/rooms/QuickRoom";
import type { ActionWas } from "@/components/rooms/RoomStage";
import { TableRoom } from "@/components/rooms/TableRoom";
import { useTableSetup, type LocalMode } from "@/components/rooms/useTableSetup";
import { Layer } from "@/lib/theme";
import { a11yHidden } from "@/lib/a11y";

interface Flying {
  flight: Flight;
  was: ActionWas;
  /** Told how the room is set, each time that changes. */
  onDraft: (draft: RoomDraft) => void;
  onStart: () => void;
  onBack: () => void;
}

function FlyingTable({ mode, carried, onDraft, ...rest }: Flying & { mode: LocalMode; carried?: RoomDraft }) {
  const setup = useTableSetup(mode, carried && "table" in carried ? carried.table : undefined);
  const { players, gameMode, matchLength } = setup;
  useEffect(() => onDraft({ mode, table: { players, gameMode, matchLength } }), [gameMode, matchLength, mode, onDraft, players]);
  return <TableRoom mode={mode} setup={setup} ready {...rest} />;
}

function FlyingMeeting({ mode, carried, onDraft, onStart, ...rest }: Flying & { mode: "online" | "friends"; carried?: RoomDraft }) {
  const [quick, setQuick] = useState(carried && "quick" in carried ? carried.quick : FIRST_QUICK_MODE);
  useEffect(() => onDraft({ mode, quick }), [mode, onDraft, quick]);
  if (mode === "online") return <QuickRoom mode={quick} onMode={setQuick} onSearch={onStart} {...rest} />;
  return <HubRoom table={quick} onTable={setQuick} onCreate={onStart} {...rest} />;
}

/** The room behind the front card, as home draws it: out of sight and ready until the camera sets off. */
export function FlyingRoom({
  mode,
  carried,
  shown,
  leaving,
  ...flying
}: Flying & {
  mode: HomeMode;
  /** How the room the camera is coming back out of was set. */
  carried?: RoomDraft;
  shown: boolean;
  /** On the way out home is what answers a press. */
  leaving: boolean;
}) {
  return (
    <View pointerEvents={shown && !leaving ? "auto" : "none"} style={[styles.flyingRoom, !shown && styles.unseen]} {...a11yHidden(!shown || leaving)}>
      {mode === "online" || mode === "friends" ? <FlyingMeeting mode={mode} carried={carried} {...flying} /> : <FlyingTable mode={mode} carried={carried} {...flying} />}
    </View>
  );
}

const styles = StyleSheet.create({
  flyingRoom: { ...StyleSheet.absoluteFill, zIndex: Layer.overlay + 1 },
  unseen: { display: "none" },
});
