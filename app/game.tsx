// Offline game screen — a thin adapter over the shared <GameTable>.
//
// Everything visual lives in components/GameTable.tsx, and what keeps the
// offline table moving lives in context/offlineDriver.ts. What is left here is
// the mapping between them, and the end-of-match board's actions.

import React, { useEffect, useState } from "react";
import { router } from "expo-router";
import {
  useLocalExchange,
  useLocalMatch,
  useLocalSession,
  useLocalTable,
} from "@/context/gameHooks";
import { useOfflineDriver } from "@/context/offlineDriver";
import { ConfirmDialog, type ConfirmRequest } from "@/components/ConfirmDialog";
import { GameTable } from "@/components/GameTable";
import { returnFocusToHand } from "@/components/table/useTableKeys";
import { useRooms } from "@/components/rooms/roomsSlot";
import { RoomModeProvider } from "@/components/roomMode";
import { TurnClockRow } from "@/components/TurnClockRow";
import { e2e } from "@/lib/e2eConfig";
import { uiFeedback } from "@/lib/device/feedback";
import { useTranslation } from "@/lib/i18n";
import { routeErrorBoundary } from "@/components/RouteErrorBoundary";
import { useNotification } from "@/context/NotificationContext";
import { awaySummaryNotice } from "@/context/awaySummary";

export const ErrorBoundary = routeErrorBoundary("offline");

const HAND_OFF_W = 132;

export default function GameScreen() {
  const { t } = useTranslation();
  const [confirming, setConfirming] = useState<ConfirmRequest | null>(null);
  const { gameState, playCards, passTurn } = useLocalTable();
  const { resetGame, restored } = useLocalSession();
  const { exchangeAnnouncing, exchangeAnnounceData, chooseExchangeCard, acknowledgeExchange } = useLocalExchange();
  const { match, startNewMatch } = useLocalMatch();
  const driver = useOfflineDriver(confirming !== null);
  const rooms = useRooms();

  useEffect(() => {
    if (!gameState) router.replace("/");
  }, [gameState]);

  const { showNotification } = useNotification();
  useEffect(() => {
    if (e2e.awaySummary) showNotification(awaySummaryNotice(e2e.awaySummary));
  }, [showNotification]);

  if (!gameState) return null;

  const { players } = gameState;
  const to = driver.handOff?.to ?? 0;
  // Whoever sits before the next player and holds a device at all.
  const from = players.map((_, i) => (to + players.length - 1 - i) % players.length).find((seat) => players[seat].type === "human") ?? to;
  const next = driver.handOff && { name: gameState.players[driver.handOff.to].name };
  const handOff: ConfirmRequest | null = driver.handOff && next && {
    title: t("offlineGame.handOffTitle", next),
    body: t("offlineGame.handOffBody", next),
    confirmLabel: t("offlineGame.handOffReveal"),
    onConfirm: driver.handOff.onReveal,
    face: rooms && <rooms.HandOffCard key={to} names={players.map(({ name }) => name)} from={from} to={to} w={HAND_OFF_W} />,
  };
  const rounds = match.rounds ?? [];
  const lastPlacementPoints = rounds[rounds.length - 1]?.pointsAwarded ?? {};

  const mode = gameState.players.some((p) => p.type === "bot") ? "offline" : "passAndPlay";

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
          resetGame();
          router.replace("/");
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
      tableCovered={driver.hand === "covered"}
      onPlay={playCards}
      onPass={passTurn}
      onExchangeGive={chooseExchangeCard}
      onExchangeReady={driver.onExchangeReady}
      onDealing={driver.onDealing}
      onMenuOpen={driver.onMenuOpen}
      onRoundLanded={driver.onRoundLanded}
      onPlayOutThrow={driver.onPlayOutThrow}
      roundResult={driver.roundResult}
      onQuit={() =>
        setConfirming({
          title: t("onlineGame.quitConfirmTitle"),
          body: t("offlineGame.quitConfirmBody"),
          cancelLabel: t("common.cancel"),
          confirmLabel: t("offlineGame.quitConfirmConfirm"),
          destructive: true,
          onConfirm: () => {
            resetGame();
            router.replace("/");
          },
        })
      }
      turnTimer={driver.turnTimer}
      autoPassed={driver.autoPassed}
      sheetExtra={(scale) => <TurnClockRow scale={scale} />}
      exchangeAnnouncement={{
        visible: exchangeAnnouncing,
        data: exchangeAnnounceData,
        onDismiss: acknowledgeExchange,
        holdMsOverride: driver.exchangeHold,
      }}
      overlays={() => (
        // One dialog for both: iOS can refuse a modal presented while another is on its way out.
        <ConfirmDialog request={confirming ?? handOff} onClose={() => setConfirming(null)} onDismiss={returnFocusToHand} />
      )}
    />
    </RoomModeProvider>
  );
}
