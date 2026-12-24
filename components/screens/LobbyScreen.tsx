import React, { useCallback, useEffect, useRef, useState } from "react";
import { BackHandler } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { ConfirmDialog, type ConfirmRequest } from "@/components/ConfirmDialog";
import { flyBack, takeLanding, toTable } from "@/components/rooms/flightPlan";
import { RoomScreen } from "@/components/rooms/RoomScreen";
import { TableRoom } from "@/components/rooms/TableRoom";
import { useTableSetup, type LocalMode } from "@/components/rooms/useTableSetup";
import { leaveScreen } from "@/components/ScreenHeader";
import { useLocalSession } from "@/context/gameHooks";
import { usePrefersReducedMotion } from "@/lib/accessibility";
import { useTranslation } from "@/lib/i18n";

export function LobbyScreen() {
  const { t } = useTranslation();
  const { mode: asked } = useLocalSearchParams<{ mode: "bot" | "local" }>();
  const mode: LocalMode = asked === "bot" ? "offline" : "passAndPlay";
  const [landing] = useState(takeLanding);
  const setup = useTableSetup(mode, landing && "table" in landing.draft ? landing.draft.table : undefined);
  const { setupGame, hasSavedGame, bootSettled } = useLocalSession();
  const [confirming, setConfirming] = useState<ConfirmRequest | null>(null);
  const reduceMotion = usePrefersReducedMotion();

  const startGame = () => {
    toTable(() => {
      setupGame(setup.players, setup.gameMode, setup.matchLength);
      router.replace("/game");
    });
  };

  const start = () => {
    if (!hasSavedGame) {
      startGame();
      return;
    }
    setConfirming({
      title: t("lobby.replaceSavedTitle"),
      body: t("lobby.replaceSavedBody"),
      cancelLabel: t("common.cancel"),
      confirmLabel: t("lobby.replaceSavedConfirm"),
      destructive: true,
      onConfirm: startGame,
    });
  };

  // Pressed on home's copy of this room, before the camera had arrived in the real one.
  const pressed = useRef(landing?.start ?? false);
  useEffect(() => {
    if (!pressed.current || !bootSettled) return;
    pressed.current = false;
    start();
  });

  const { players, gameMode, matchLength } = setup;
  const flown = landing !== null;
  const back = useCallback(() => {
    if (reduceMotion || !flown || !flyBack({ mode, table: { players, gameMode, matchLength } }, leaveScreen)) leaveScreen();
  }, [flown, gameMode, matchLength, mode, players, reduceMotion]);
  useEffect(() => {
    const asked = BackHandler.addEventListener("hardwareBackPress", () => {
      back();
      return true;
    });
    return () => asked.remove();
  }, [back]);

  return (
    <RoomScreen>
      <TableRoom mode={mode} setup={setup} ready={bootSettled} success={!hasSavedGame} onBack={back} onStart={start} />
      <ConfirmDialog request={confirming} onClose={() => setConfirming(null)} />
    </RoomScreen>
  );
}
