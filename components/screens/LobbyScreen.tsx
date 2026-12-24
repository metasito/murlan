import React, { useState } from "react";
import { router, useLocalSearchParams } from "expo-router";
import { ConfirmDialog, type ConfirmRequest } from "@/components/ConfirmDialog";
import { takeLanding, toTable } from "@/components/rooms/flightPlan";
import { RoomScreen } from "@/components/rooms/RoomScreen";
import { useKeptStart, useRoomBack } from "@/components/rooms/roomWays";
import { TableRoom } from "@/components/rooms/TableRoom";
import { useTableSetup, type LocalMode } from "@/components/rooms/useTableSetup";
import { leaveScreen } from "@/lib/goHome";
import { useLocalSession } from "@/context/gameHooks";
import { useTranslation } from "@/lib/i18n";
import { useBackToClose } from "@/lib/useBackGuard";

export function LobbyScreen() {
  const { t } = useTranslation();
  const { mode: asked } = useLocalSearchParams<{ mode: "bot" | "local" }>();
  const mode: LocalMode = asked === "bot" ? "offline" : "passAndPlay";
  const [landing] = useState(takeLanding);
  const setup = useTableSetup(mode, landing && "table" in landing.draft ? landing.draft.table : undefined);
  const { setupGame, hasSavedGame, bootSettled } = useLocalSession();
  const [confirming, setConfirming] = useState<ConfirmRequest | null>(null);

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

  useKeptStart(landing?.start ?? false, bootSettled, start);
  const { players, gameMode, matchLength } = setup;
  const back = useRoomBack({ mode, table: { players, gameMode, matchLength } }, landing !== null, leaveScreen);
  useBackToClose(back);

  return (
    <RoomScreen>
      <TableRoom mode={mode} setup={setup} ready={bootSettled} success={!hasSavedGame} onBack={back} onStart={start} />
      <ConfirmDialog request={confirming} onClose={() => setConfirming(null)} />
    </RoomScreen>
  );
}
