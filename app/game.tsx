// Offline game screen — a thin adapter over the shared <GameTable>.
//
// Everything visual lives in components/GameTable.tsx, and what keeps the
// offline table moving lives in context/offlineDriver.ts. What is left here is
// the mapping between them, and the end-of-match board's actions.

import React, { useCallback, useEffect, useRef, useState } from "react";
import { router } from "expo-router";
import {
  useLocalExchange,
  useLocalMatch,
  useLocalSession,
  useLocalTable,
} from "@/context/gameHooks";
import { useOfflineDriver } from "@/context/offlineDriver";
import { ConfirmDialog, type ConfirmRequest } from "@/components/ConfirmDialog";
import { useDialogScale } from "@/components/DialogCard";
import { atTable, GameTable } from "@/components/gameTableSlot";
import { returnFocusToHand, returnFocusToMenu } from "@/components/table/useTableKeys";
import { useRooms } from "@/components/rooms/roomsSlot";
import { riseInto } from "@/components/rooms/flightPlan";
import { fromTable } from "@/components/table/leftTable";
import { RoomModeProvider } from "@/components/roomMode";
import { e2e } from "@/lib/e2eConfig";
import { uiFeedback } from "@/lib/device/feedback";
import { useTranslation } from "@/lib/i18n";
import { routeErrorBoundary } from "@/components/RouteErrorBoundary";
import { useNotification } from "@/context/NotificationContext";
import { useSystemBack } from "@/lib/useBackGuard";
import { useInFront } from "@/lib/useInFront";
import { readTableHandles, storeTableHandles } from "@/lib/tableHandles";
import { TABLE_AGAIN } from "@/context/onlineRouting";
import { awaySummaryNotice } from "@/context/awaySummary";
import { useMatchTeaches } from "@/context/useMatchTeaches";
import { useLiveMatchAwake } from "@/lib/device/keepAwake";

export const ErrorBoundary = routeErrorBoundary("offline");

const HAND_OFF_W = 104;

/** The way the match on this device is played. */
function useRoom() {
  const { gameState } = useLocalTable();
  return gameState && (gameState.players.some((p) => p.type === "bot") ? "offline" : "passAndPlay");
}

function GameScreen() {
  const { t } = useTranslation();
  const [confirming, setConfirming] = useState<ConfirmRequest | null>(null);
  const { gameState, restored, playCards, passTurn } = useLocalTable();
  const { resetGame } = useLocalSession();
  const { exchangeAnnouncing, exchangeAnnounceData, chooseExchangeCard, acknowledgeExchange } = useLocalExchange();
  const { match, startNewMatch } = useLocalMatch();
  const driver = useOfflineDriver(confirming !== null);
  useLiveMatchAwake(!!gameState && !gameState.roundOver && !match.over);
  const rooms = useRooms();
  const dialogScale = useDialogScale();

  /** Already on the way home: a second way there would put a new home over the one the camera comes up into. */
  const going = useRef(false);
  useEffect(() => {
    if (gameState || going.current) return;
    going.current = true;
    // Both tables have this address, and one loaded again starts here: the online one is asked for before home is.
    readTableHandles().then(({ roomId, watchedCode }) => (roomId || watchedCode ? router.replace(TABLE_AGAIN) : router.dismissTo("/")), () => router.dismissTo("/"));
  }, [gameState]);
  // Whoever plays here watches nothing any more: this address loaded again must not take them back to a table left by closing it.
  const playing = gameState !== null;
  useEffect(() => {
    if (playing) void storeTableHandles({ watchedCode: null });
  }, [playing]);

  const { showNotification } = useNotification();
  useEffect(() => {
    if (e2e.awaySummary) showNotification(awaySummaryNotice(e2e.awaySummary));
  }, [showNotification]);

  useMatchTeaches(gameState !== null && match.over);

  const mode = useRoom() ?? "offline";
  const goHome = (match: "kept" | "ended") =>
    fromTable(() => {
      going.current = true;
      if (match === "ended") resetGame();
      riseInto(mode);
      router.dismissTo("/");
    });
  const back = useRef(goHome);
  useEffect(() => {
    back.current = goHome;
  });
  const [leaving, setLeaving] = useState(false);
  // Nobody is asked, so nothing is given up: the match waits on home as it does for a closed app.
  const leaveKept = useCallback(() => {
    setLeaving(true);
    back.current("kept");
  }, []);
  useSystemBack(useInFront() && gameState !== null, leaveKept);

  if (!gameState) return null;

  const { players } = gameState;
  const next = driver.handOff && { name: players[driver.handOff.to].name };
  const handOff: ConfirmRequest | null = driver.handOff && next && {
    title: t("offlineGame.handOffTitle", next),
    body: t("offlineGame.handOffBody", next),
    confirmLabel: t("offlineGame.handOffReveal"),
    onConfirm: driver.handOff.onReveal,
    onBack: leaveKept,
    onDismiss: returnFocusToHand,
    face: rooms && <rooms.HandOffCard names={players.map(({ name }) => name)} to={driver.handOff.to} w={HAND_OFF_W * dialogScale} />,
  };
  const rounds = match.rounds ?? [];
  const lastPlacementPoints = rounds[rounds.length - 1]?.pointsAwarded ?? {};

  return (
    <RoomModeProvider mode={mode}>
    <GameTable
      gameState={gameState}
      restored={restored}
      matchOver={match.over}
      matchWinners={match.winners}
      placementPoints={lastPlacementPoints}
      matchScore={{ scores: match.scores, target: match.target, single: match.length === "single" }}
      matchRating={e2e.matchRating}
      matchActions={{
        onHome: () => {
          uiFeedback("light");
          goHome("ended");
        },
        again: {
          testID: "btn-new-match",
          onPress: () => {
            uiFeedback("medium");
            startNewMatch();
          },
        },
      }}
      viewerSeat={driver.viewerSeat}
      hand={driver.hand}
      tableCovered={driver.tableCovered}
      onPlay={playCards}
      onPass={passTurn}
      onExchangeGive={chooseExchangeCard}
      onExchangeReady={driver.onExchangeReady}
      onDealing={driver.onDealing}
      onMenuOpen={driver.onMenuOpen}
      onRoundLanded={driver.onRoundLanded}
      onPlayOutThrow={driver.onPlayOutThrow}
      onShown={driver.onShown}
      roundResult={driver.roundResult}
      onQuit={() =>
        setConfirming({
          title: t("onlineGame.quitConfirmTitle"),
          body: t("offlineGame.quitConfirmBody"),
          cancelLabel: t("common.cancel"),
          confirmLabel: t("offlineGame.quitConfirmConfirm"),
          destructive: true,
          onConfirm: () => goHome("ended"),
          onDismiss: returnFocusToMenu,
        })
      }
      turnTimer={driver.turnTimer}
      ownClock
      autoPassed={driver.autoPassed}
      passHeld={driver.held}
      exchangeAnnouncement={{
        visible: exchangeAnnouncing,
        data: exchangeAnnounceData,
        onDismiss: acknowledgeExchange,
        holdMsOverride: driver.exchangeHold,
      }}
      overlays={() => (
        // One dialog for both: iOS can refuse a modal presented while another is on its way out.
        <ConfirmDialog request={confirming ?? (leaving ? null : handOff)} onClose={() => setConfirming(null)} />
      )}
    />
    </RoomModeProvider>
  );
}

export default atTable(GameScreen, useRoom);
