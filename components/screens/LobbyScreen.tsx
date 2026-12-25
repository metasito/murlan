import React, { useRef, useState } from "react";
import { router, useLocalSearchParams } from "expo-router";
import { ConfirmDialog, type ConfirmRequest } from "@/components/ConfirmDialog";
import { landingOf, toTable } from "@/components/rooms/flightPlan";
import { RoomScreen } from "@/components/rooms/RoomScreen";
import { useKeptStart, usePressedBefore, useRoomBack, useRoomLeaving } from "@/components/rooms/roomWays";
import { TableRoom } from "@/components/rooms/TableRoom";
import { useTableSetup, type LocalMode } from "@/components/rooms/useTableSetup";
import { leaveScreen } from "@/lib/goHome";
import { useLocalSession } from "@/context/gameHooks";
import { useTranslation } from "@/lib/i18n";

export function LobbyScreen() {
  const { t } = useTranslation();
  const { mode: asked, after } = useLocalSearchParams<{ mode: "bot" | "local"; after?: "lesson" }>();
  const mode: LocalMode = asked === "bot" ? "offline" : "passAndPlay";
  const [landing] = useState(() => landingOf(mode));
  const setup = useTableSetup(mode, landing?.draft.table);
  const pressed = usePressedBefore(landing, (draft) => setup.adopt(draft.table));
  const { setupGame, hasSavedGame, bootSettled } = useLocalSession();
  const [confirming, setConfirming] = useState<ConfirmRequest | null>(null);

  // The room stands on, and can be pressed, while the table is made; by then the game just set up is a saved one.
  const started = useRef(false);
  const startGame = () => {
    started.current = true;
    toTable(() => {
      setupGame(setup.players, setup.gameMode, setup.matchLength);
      router.replace("/game", { inTransition: true });
    });
  };

  const start = () => {
    if (started.current) return;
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

  useKeptStart(pressed.start, bootSettled, start);
  const { players, gameMode, matchLength } = setup;
  const back = useRoomBack({ mode, table: { players, gameMode, matchLength } }, landing !== null, leaveScreen);
  useRoomLeaving(back, landing !== null, pressed.back);

  return (
    <RoomScreen fades={after === "lesson"}>
      <TableRoom mode={mode} setup={setup} ready={bootSettled} success={!hasSavedGame} onBack={back} onStart={start} />
      <ConfirmDialog request={confirming} onClose={() => setConfirming(null)} />
    </RoomScreen>
  );
}
