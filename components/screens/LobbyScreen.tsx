import React, { useEffect, useRef, useState } from "react";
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

  // The match it deals is a saved one from that moment, while this room still stands and can be pressed.
  const opening = useRef(false);
  // The table may open a moment later, and by then the player may have gone back.
  useEffect(() => () => void (opening.current = false), []);
  const startGame = () => {
    if (opening.current) return;
    opening.current = true;
    toTable(() => {
      if (!opening.current) return;
      setupGame(setup.players, setup.gameMode, setup.matchLength);
      router.replace("/game", { inTransition: true });
    });
  };

  const start = () => {
    if (opening.current) return;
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
  const away = useRoomBack({ mode, table: { players, gameMode, matchLength } }, landing !== null, leaveScreen);
  // At once: the camera flies home before this room is taken away, and the table must not open meanwhile.
  const back = () => {
    opening.current = false;
    away();
  };
  useRoomLeaving(back, landing !== null, pressed.back);

  return (
    <RoomScreen mode={mode} fades={after === "lesson"}>
      <TableRoom mode={mode} setup={setup} ready={bootSettled} success={!hasSavedGame} onBack={back} onStart={start} />
      <ConfirmDialog request={confirming} onClose={() => setConfirming(null)} />
    </RoomScreen>
  );
}
