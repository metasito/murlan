import React, { useEffect } from "react";
import { StyleSheet, View } from "react-native";
import type { Flight } from "@/components/parts/camera";
import { TableRoom, type ActionWas } from "@/components/rooms/TableRoom";
import { useTableSetup, type LocalMode, type TableDraft } from "@/components/rooms/useTableSetup";
import { Layer } from "@/lib/theme";
import { a11yHidden } from "@/lib/a11y";

/** The room behind the front card, as home draws it: out of sight and ready until the camera sets off. */
export function FlyingRoom({
  mode,
  carried,
  flight,
  shown,
  leaving,
  was,
  onDraft,
  onStart,
  onBack,
}: {
  mode: LocalMode;
  /** How the table was set in the room the camera is coming back out of. */
  carried?: TableDraft;
  flight: Flight;
  shown: boolean;
  /** On the way out home is what answers a press. */
  leaving: boolean;
  was: ActionWas;
  /** Told how the table is set, each time that changes. */
  onDraft: (draft: TableDraft) => void;
  onStart: () => void;
  onBack: () => void;
}) {
  const setup = useTableSetup(mode, carried);
  const { players, gameMode, matchLength } = setup;
  useEffect(() => onDraft({ players, gameMode, matchLength }), [gameMode, matchLength, onDraft, players]);
  return (
    <View pointerEvents={shown && !leaving ? "auto" : "none"} style={[styles.flyingRoom, !shown && styles.unseen]} {...a11yHidden(!shown || leaving)}>
      <TableRoom
        mode={mode}
        setup={setup}
        flight={flight}
        was={was}
        ready
        onBack={onBack}
        onStart={onStart}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  flyingRoom: { ...StyleSheet.absoluteFill, zIndex: Layer.overlay + 1 },
  unseen: { display: "none" },
});
