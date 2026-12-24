import React, { useCallback, useEffect, useRef, useState } from "react";
import { BackHandler } from "react-native";
import { router } from "expo-router";
import { leaveScreen } from "@/components/ScreenHeader";
import { flyBack, takeQuickLanding } from "@/components/rooms/flightPlan";
import { FIRST_QUICK_MODE, QUICK_MODES } from "@/components/rooms/quickModes";
import { QuickRoom } from "@/components/rooms/QuickRoom";
import { RoomScreen } from "@/components/rooms/RoomScreen";
import { useOnlineRoom, useServerError } from "@/context/onlineGameHooks";
import { usePrefersReducedMotion } from "@/lib/accessibility";

export function QuickmatchScreen() {
  const { quickmatch, leaveRoom } = useOnlineRoom();
  const error = useServerError("lobby");
  const reduceMotion = usePrefersReducedMotion();
  const [landing] = useState(() => takeQuickLanding("online"));
  const [mode, setMode] = useState(landing?.quick ?? FIRST_QUICK_MODE);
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

  // Pressed on home's copy of this room, before the camera had arrived in the real one.
  const pressed = useRef(landing?.start ?? false);
  useEffect(() => {
    if (!pressed.current) return;
    pressed.current = false;
    search();
  }, [search]);

  const cancel = useCallback(() => {
    leaveRoom();
    setSearching(false);
  }, [leaveRoom]);
  const leave = useCallback(() => {
    const away = landing ? () => router.dismissTo("/") : leaveScreen;
    if (reduceMotion || !landing || !flyBack({ mode: "online", quick: mode }, away)) away();
  }, [landing, mode, reduceMotion]);
  const back = useCallback(() => {
    if (searching && !error) cancel();
    else leave();
  }, [cancel, error, leave, searching]);
  useEffect(() => {
    const asked = BackHandler.addEventListener("hardwareBackPress", () => {
      back();
      return true;
    });
    return () => asked.remove();
  }, [back]);

  return (
    <RoomScreen>
      <QuickRoom mode={mode} onMode={setMode} searching={searching && !error} refused={error?.text} onBack={back} onSearch={search} onCancel={cancel} />
    </RoomScreen>
  );
}
