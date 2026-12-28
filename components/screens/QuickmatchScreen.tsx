import React, { useCallback, useRef, useState } from "react";
import { landingOf } from "@/components/rooms/flightPlan";
import { FIRST_QUICK_MODE, QUICK_MODES } from "@/components/rooms/quickModes";
import { QuickRoom } from "@/components/rooms/QuickRoom";
import { RoomScreen } from "@/components/rooms/RoomScreen";
import { useKeptStart, usePressedBefore, useRoomBack, useRoomLeaving } from "@/components/rooms/roomWays";
import { useLinkWords } from "@/components/rooms/useLinkWords";
import { useOnlineRoom, useServerError } from "@/context/onlineGameHooks";

export function QuickmatchScreen() {
  const { quickmatch, leaveRoom } = useOnlineRoom();
  const error = useServerError("lobby");
  const link = useLinkWords();
  const [landing] = useState(() => landingOf("online"));
  const [mode, setMode] = useState(landing?.draft.quick ?? FIRST_QUICK_MODE);
  const pressed = usePressedBefore(landing, (draft) => setMode(draft.quick));
  const [searching, setSearching] = useState(false);

  const latestSearch = useRef(0);
  const search = useCallback(() => {
    const id = ++latestSearch.current;
    const { maxPlayers, gameMode } = QUICK_MODES[mode];
    setSearching(true);
    void quickmatch(maxPlayers, gameMode).then((mayBeMatching) => {
      if (id === latestSearch.current && !mayBeMatching) setSearching(false);
    });
  }, [mode, quickmatch]);

  useKeptStart(pressed.start, true, search);

  const start = () => {
    if (link.silent) link.again();
    search();
  };
  const cancel = useCallback(() => {
    leaveRoom();
    setSearching(false);
  }, [leaveRoom]);
  const leave = useRoomBack({ mode: "online", quick: mode }, landing !== null);
  const back = () => {
    if (searching && !error) cancel();
    else leave();
  };
  useRoomLeaving(back, landing !== null, pressed.back);

  return (
    <RoomScreen mode="online">
      <QuickRoom mode={mode} onMode={setMode} searching={searching && !error} refused={error?.text} link={link} onBack={back} onSearch={start} onCancel={cancel} />
    </RoomScreen>
  );
}
