// Capture screen — a fourth thin adapter over <GameTable>, for a person
// holding a device.
//
// It exists because nothing this repo can run reaches iOS. Playwright renders
// Chromium and `react-test-renderer` computes no layout and no paint, so the
// only instrument that sees a native-only rendering defect is a human with the
// app open, and the fix loop for one is: name a state, reach it, photograph it.
// `lib/captureStates.ts` names them; this reaches them.
//
// It renders <GameTable> from a state built in memory rather than seeding a
// save and navigating to `/game`, because `/game` runs the bot turn loop: a save
// with the turn on a bot is a bot's turn for about a second — long enough to
// navigate to and not to photograph. Nothing here advances the turn unless the
// swing knob is pressed.
//
// Development and e2e builds only (`captureEnabled`), so a capture harness can
// never be a way into a real player's app: `app/_layout.tsx`'s `Stack.Protected`
// keeps the route off the navigator, and `CaptureScreen`'s own check below
// shows an unavailable message if the route is reached anyway.
import React, { useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import Ionicons from "@expo/vector-icons/Ionicons";
import { GameTable } from "@/components/GameTable";
import { MenuLayout } from "@/components/MenuLayout";
import {
  ALL_CAPTURE_STATES,
  CAPTURE_VIEWER_SEAT,
  captureGameState,
  captureStateById,
  swing,
  rethrow,
} from "@/lib/captureStates";
import { captureEnabled } from "@/lib/captureRoute";
import { Colors, FontSize, IconSize, pressDim, Radius, Spacing, TOUCH_TARGET_MIN, Type } from "@/lib/theme";
import type { GameState } from "@/lib/game/gameEngine";
import { a11yHidden } from "@/lib/a11y";

/**
 * Its own labels, in English, off the translation layer on purpose: these are
 * read by whoever is taking the capture, never by a player, and a key in three
 * locales for a screen no player can open is three keys to keep in step for
 * nothing.
 */
const COPY = {
  title: "Capture",
  body: "Pick a state, turn the device landscape, and photograph it. One shot per state.",
  swing: "Move the lamp to the next seat",
  rethrow: "Throw the pile again",
  unavailable: "The capture screen is a development or e2e build only.",
} as const;

export default function CaptureScreen() {
  if (!captureEnabled()) {
    return (
      <MenuLayout>
        <Text style={styles.body}>{COPY.unavailable}</Text>
      </MenuLayout>
    );
  }
  return <CaptureHarness />;
}

function CaptureHarness() {
  const { state: stateId } = useLocalSearchParams<{ state?: string }>();
  const picked = captureStateById(stateId);
  // Before the null guard: a hook that runs on one render and not the next is
  // the error this ordering exists to prevent.
  const [live, setLive] = useState<{ id: string; game: GameState } | null>(null);
  const seeded = React.useMemo(
    () => (picked ? captureGameState(picked) : null),
    [picked]
  );

  if (!picked || !seeded) return <CaptureList />;

  // Built once per state, not per render: `captureGameState` replays its round
  // on a fresh deck, and a new card object on every render restarts the deal animation
  // the capture is waiting to finish.
  const gameState = live?.id === picked.id ? live.game : seeded;
  const move = (to: (s: GameState) => GameState) => setLive({ id: picked.id, game: to(gameState) });

  return (
    <GameTable
      gameState={gameState}
      viewerSeat={CAPTURE_VIEWER_SEAT}
      ownLink={picked.link}
      // A capture is of a frame, not of a hand being played: the table stays on
      // the state it was asked for until the swing knob moves it.
      onPlay={() => {}}
      onPass={() => {}}
      onExchangeGive={() => {}}
      onQuit={() => router.replace("/capture")}
      // The rail's lower knob, where the online table puts reactions. The swing
      // between two lamp positions is a state of its own and the only one that
      // needs an input to reach, so it takes a control that is already part of
      // the chrome rather than an overlay that would sit in the photograph.
      railExtra={() => (
        <View style={styles.knobs}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={COPY.swing}
            testID={`capture-${picked.id}`}
            onPress={() => move(swing)}
            style={pressDim(styles.swing)}
          >
            <Ionicons name="arrow-forward-outline" size={IconSize.m} color={Colors.textMuted} {...a11yHidden()} />
          </Pressable>
          {gameState.lastPlayedCombination && (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={COPY.rethrow}
              onPress={() => move(rethrow)}
              style={pressDim(styles.swing)}
            >
              <Ionicons name="refresh-outline" size={IconSize.m} color={Colors.textMuted} {...a11yHidden()} />
            </Pressable>
          )}
        </View>
      )}
    />
  );
}

function CaptureList() {
  return (
    <MenuLayout>
      <Text style={styles.title}>{COPY.title}</Text>
      <Text style={styles.body}>{COPY.body}</Text>
      <ScrollView contentContainerStyle={styles.list}>
        {ALL_CAPTURE_STATES.map((state) => (
          <Pressable
            key={state.id}
            accessibilityRole="button"
            accessibilityLabel={state.label}
            onPress={() => router.push({ pathname: "/capture", params: { state: state.id } })}
            style={pressDim(styles.row)}
          >
            <Text style={styles.rowId} {...a11yHidden()}>{state.id}</Text>
            <Text style={styles.rowLabel} {...a11yHidden()}>{state.label}</Text>
          </Pressable>
        ))}
      </ScrollView>
    </MenuLayout>
  );
}

const styles = StyleSheet.create({
  title: { ...Type.title, fontSize: FontSize.xl, color: Colors.text, marginBottom: Spacing.sm },
  body: { ...Type.body, fontSize: FontSize.md, color: Colors.textMuted, marginBottom: Spacing.lg },
  list: { gap: Spacing.sm, paddingBottom: Spacing.lg },
  row: {
    minHeight: TOUCH_TARGET_MIN,
    minWidth: TOUCH_TARGET_MIN,
    padding: Spacing.md,
    borderRadius: Radius.md,
    backgroundColor: Colors.bgSurface,
    gap: Spacing.xs,
  },
  rowId: { ...Type.bodyStrong, fontSize: FontSize.md, color: Colors.text },
  rowLabel: { ...Type.body, fontSize: FontSize.sm, color: Colors.textMuted },
  knobs: { gap: Spacing.xs },
  swing: {
    minWidth: TOUCH_TARGET_MIN,
    minHeight: TOUCH_TARGET_MIN,
    alignItems: "center",
    justifyContent: "center",
  },
});
