import React, { useCallback, useEffect, useRef, useState } from "react";
import { BackHandler } from "react-native";
import { InlineError } from "@/components/InlineError";
import { goHome, leaveScreen } from "@/lib/goHome";
import { flyBack, takeQuickLanding } from "@/components/rooms/flightPlan";
import { HubRoom } from "@/components/rooms/HubRoom";
import { FIRST_QUICK_MODE, QUICK_MODES } from "@/components/rooms/quickModes";
import { RoomScreen } from "@/components/rooms/RoomScreen";
import { WaitNotice } from "@/components/WaitNotice";
import { useOnlineConnection, useOnlineRoom, useServerError } from "@/context/onlineGameHooks";
import { useInvites } from "@/context/SocketContext";
import { usePrefersReducedMotion } from "@/lib/accessibility";
import { joinCode as roomCodeOf } from "@/lib/deepLink";
import { useTranslation } from "@/lib/i18n";
import { useGuardedSubmit } from "@/lib/useGuardedSubmit";

export function FriendsLobbyScreen() {
  const { t } = useTranslation();
  const reduceMotion = usePrefersReducedMotion();
  const { createRoom, joinRoom, spectateRoom, room, hasGame } = useOnlineRoom();
  const { connected, clearError } = useOnlineConnection();
  const error = useServerError("lobby");
  const { prompt: pendingInvite, clearPrompt: clearInvite, accepted: acceptedInvite } = useInvites();
  const [landing] = useState(() => takeQuickLanding("friends"));
  const [table, setTable] = useState(landing?.quick ?? FIRST_QUICK_MODE);
  const [code, setCode] = useState("");
  const canJoin = roomCodeOf(code) !== null;

  // A tap on home's invite card is the player already saying yes, so asking
  // again with the code prefilled is a step that answers nothing. The join
  // itself waits for the socket in `context/useOnlineRouting.ts`; this says so
  // meanwhile, so the wait is not a dead screen.
  const joiningInvite = acceptedInvite !== null && !room && !error;

  // An invite that merely arrived has not been answered: its code is put in place, and the player presses.
  // This screen stays mounted under a table, where nothing of its own may change.
  const asking = room || hasGame ? null : pendingInvite;
  const [promptedFor, setPromptedFor] = useState<typeof pendingInvite>(null);
  if (asking !== promptedFor) {
    setPromptedFor(asking);
    if (asking) setCode(asking.roomCode);
  }

  // The invite belongs to SocketContext, so retiring it is that provider's
  // state and cannot be touched from this one's render.
  useEffect(() => {
    if (asking) clearInvite();
  }, [asking, clearInvite]);

  const create = useCallback(() => {
    const { gameMode, maxPlayers } = QUICK_MODES[table];
    createRoom(gameMode, maxPlayers);
  }, [createRoom, table]);
  const pressed = useRef(landing?.start ?? false);
  useEffect(() => {
    if (!pressed.current || !connected) return;
    pressed.current = false;
    create();
  }, [connected, create]);

  const { submit: join, field } = useGuardedSubmit(async () => {
    if (!canJoin) return;
    setCode("");
    await joinRoom(code);
  });
  function watch() {
    if (!canJoin) return;
    setCode("");
    spectateRoom(code);
  }

  const back = useCallback(() => {
    const away = landing ? goHome : leaveScreen;
    if (reduceMotion || !landing || !flyBack({ mode: "friends", quick: table }, away)) away();
  }, [landing, reduceMotion, table]);
  const covered = room !== null || hasGame;
  useEffect(() => {
    if (covered) return;
    const asked = BackHandler.addEventListener("hardwareBackPress", () => {
      back();
      return true;
    });
    return () => asked.remove();
  }, [back, covered]);

  const notice = joiningInvite ? (
    <WaitNotice>{t("onlineLobby.joiningInvite")}</WaitNotice>
  ) : error ? (
    <InlineError message={error.text} onDismiss={() => clearError(error.seq)} lines={2} />
  ) : !connected ? (
    <WaitNotice>{t("onlineLobby.connecting")}</WaitNotice>
  ) : null;

  return (
    <RoomScreen>
      <HubRoom table={table} onTable={setTable} code={code} onCode={setCode} notice={notice} onBack={back} onCreate={() => {
        if (connected) create();
        // Kept, and answered by the effect above as soon as there is somebody to ask.
        else pressed.current = true;
      }} field={field} onJoin={() => void join()} onWatch={watch} />
    </RoomScreen>
  );
}
