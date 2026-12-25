import React, { useEffect, useRef, useState } from "react";
import { landingOf } from "@/components/rooms/flightPlan";
import { HubRoom } from "@/components/rooms/HubRoom";
import { FIRST_QUICK_MODE, QUICK_MODES } from "@/components/rooms/quickModes";
import { RoomScreen } from "@/components/rooms/RoomScreen";
import { useLinkWords } from "@/components/rooms/useLinkWords";
import { useKeptStart, usePressedBefore, useRoomBack, useRoomLeaving } from "@/components/rooms/roomWays";
import { Note } from "@/components/parts/Note";
import { useOnlineConnection, useOnlineRoom, useServerError } from "@/context/onlineGameHooks";
import { useInvites } from "@/context/SocketContext";
import { joinCode as roomCodeOf } from "@/lib/deepLink";
import { useTranslation } from "@/lib/i18n";
import { useGuardedSubmit } from "@/lib/useGuardedSubmit";

export function FriendsLobbyScreen() {
  const { t } = useTranslation();
  const { createRoom, joinRoom, spectateRoom, room, hasGame } = useOnlineRoom();
  const { connected, clearError } = useOnlineConnection();
  const link = useLinkWords();
  const error = useServerError("lobby");
  const { prompt: pendingInvite, clearPrompt: clearInvite, accepted: acceptedInvite } = useInvites();
  const [landing] = useState(() => landingOf("friends"));
  const [table, setTable] = useState(landing?.draft.quick ?? FIRST_QUICK_MODE);
  const pressed = usePressedBefore(landing, (draft) => setTable(draft.quick));
  const [code, setCode] = useState("");
  const [tried, setTried] = useState(false);
  if (room && code) {
    setCode("");
    setTried(false);
  }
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

  const create = useKeptStart(pressed.start, connected, () => {
    const { gameMode, maxPlayers } = QUICK_MODES[table];
    createRoom(gameMode, maxPlayers);
  });

  const { submit: join, field } = useGuardedSubmit(async () => {
    if (!canJoin) return;
    setTried(true);
    await joinRoom(code);
  });
  // A code that comes whole was pasted, and was copied to be used.
  const pasted = useRef(false);
  useEffect(() => {
    if (!pasted.current || !canJoin || room || !connected) return;
    pasted.current = false;
    void join();
  }, [canJoin, code, connected, join, room]);
  function watch() {
    if (!canJoin) return;
    setTried(true);
    spectateRoom(code);
  }
  // Refused, a code stays where it was typed until it is touched.
  const wrong = tried ? error?.text : undefined;
  function type(next: string) {
    pasted.current = roomCodeOf(next) !== null && next.length - code.length > 1;
    setCode(next);
    setTried(false);
    if (wrong && error) clearError(error.seq);
  }

  const back = useRoomBack({ mode: "friends", quick: table }, landing !== null);
  useRoomLeaving(back, landing !== null, pressed.back, room === null && !hasGame);

  const notice = joiningInvite ? (
    <Note of="waiting" lines={1}>{t("onlineLobby.joiningInvite")}</Note>
  ) : error && !wrong ? (
    <Note of="failed" onDismiss={() => clearError(error.seq)} lines={2}>{error.text}</Note>
  ) : link.words ? (
    <Note of={link.silent ? "failed" : "waiting"} lines={1}>{link.words}</Note>
  ) : null;

  return (
    <RoomScreen>
      <HubRoom table={table} onTable={setTable} code={code} onCode={type} wrong={wrong} notice={notice} onBack={back} onCreate={create} field={field} onJoin={() => void join()} onWatch={watch} />
    </RoomScreen>
  );
}
