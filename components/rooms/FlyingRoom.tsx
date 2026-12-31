import React, { useLayoutEffect, useState, type ReactNode } from "react";
import { Platform, StyleSheet, View } from "react-native";
import { useAnimatedReaction } from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import type { HomeMode } from "@/components/homeMenuModel";
import { keysIn, type Flight } from "@/components/parts/camera";
import { keptDraft, type RoomDraft } from "@/components/rooms/flightPlan";
import { HubRoom } from "@/components/rooms/HubRoom";
import { FIRST_QUICK_MODE, type QuickModeId } from "@/components/rooms/quickModes";
import { QuickRoom } from "@/components/rooms/QuickRoom";
import type { ActionWas } from "@/components/rooms/RoomStage";
import { TableRoom } from "@/components/rooms/TableRoom";
import { useTableSetup, type LocalMode } from "@/components/rooms/useTableSetup";
import { webDeps } from "@/lib/platform";
import { Layer } from "@/lib/theme";
import { a11yVeiled } from "@/lib/a11y";

interface Flying {
  flight: Flight;
  was: ActionWas;
  /** Told how the room is set, each time that changes. */
  onDraft: (draft: RoomDraft) => void;
  onStart: () => void;
  onBack: () => void;
}

function FlyingTable({ mode, carried, onDraft, ...rest }: Flying & { mode: LocalMode; carried?: RoomDraft }) {
  // Told as it is pressed too: the room's own screen may take this one away before what was pressed is drawn.
  const setup = useTableSetup(mode, carried && "table" in carried ? carried.table : undefined, (table) => onDraft({ mode, table }));
  const { players, gameMode, matchLength } = setup;
  useLayoutEffect(() => onDraft({ mode, table: { players, gameMode, matchLength } }), [gameMode, matchLength, mode, onDraft, players]);
  return <TableRoom mode={mode} setup={setup} ready {...rest} />;
}

function FlyingMeeting({ mode, carried, onDraft, onStart, ...rest }: Flying & { mode: "online" | "friends"; carried?: RoomDraft }) {
  const [quick, setQuick] = useState(carried && "quick" in carried ? carried.quick : FIRST_QUICK_MODE);
  useLayoutEffect(() => onDraft({ mode, quick }), [mode, onDraft, quick]);
  const choose = (next: QuickModeId) => {
    setQuick(next);
    onDraft({ mode, quick: next });
  };
  if (mode === "online") return <QuickRoom mode={quick} onMode={choose} onSearch={onStart} {...rest} />;
  return <HubRoom table={quick} onTable={choose} onCreate={onStart} {...rest} />;
}

/** Answers a finger once the keys have arrived: the second tap of two on home's button lands on a key still on its way here. A part of its own, so that its turning draws no room again. */
function Answers({ flight, shown, leaving, children }: { flight: Flight; shown: boolean; leaving: boolean; children: ReactNode }) {
  const [arrived, setArrived] = useState(false);
  useAnimatedReaction(
    () => keysIn(flight.clock.get(), flight.heading.get()),
    (now, was) => {
      if (now !== was) scheduleOnRN(setArrived, now);
    },
    webDeps([flight])
  );
  const open = shown && arrived && !leaving;
  // The outer part keeps a finger from home's cards while the room is on its way.
  // Veiled too: in a browser `pointerEvents` does not reach what stands in a "box-none" part of the room.
  return (
    <View testID="flying-room" pointerEvents={shown && !leaving ? "auto" : "none"} style={[styles.flyingRoom, !shown && styles.unseen]}>
      <View pointerEvents={open ? "auto" : "none"} style={StyleSheet.absoluteFill} {...a11yVeiled(!open)}>
        {children}
      </View>
    </View>
  );
}

/** The room behind the front card, as home draws it: out of sight and ready until the camera sets off. */
export function FlyingRoom({
  mode,
  carried = keptDraft(mode),
  shown,
  leaving,
  ...flying
}: Flying & {
  mode: HomeMode;
  /** How the room the camera is coming back out of was set; otherwise it stands as on the last visit. */
  carried?: RoomDraft;
  shown: boolean;
  /** On the way out home is what answers a press. */
  leaving: boolean;
}) {
  return (
    <Answers flight={flying.flight} shown={shown} leaving={leaving}>
      {mode === "online" || mode === "friends" ? <FlyingMeeting mode={mode} carried={carried} {...flying} /> : <FlyingTable mode={mode} carried={carried} {...flying} />}
    </Answers>
  );
}

const styles = StyleSheet.create({
  flyingRoom: { ...StyleSheet.absoluteFill, zIndex: Layer.overlay + 1 },
  // An app lays nothing out and asks for no picture under `display: "none"`: the room would be made in the frame it is first seen in.
  unseen: Platform.OS === "web" ? { display: "none" } : { opacity: 0 },
});
