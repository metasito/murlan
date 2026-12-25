import React, { type ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { homeLayout } from "@/components/homeCardField";
import { HOME_MODES } from "@/components/homeModes";
import type { Flight } from "@/components/parts/camera";
import { useTextRoom } from "@/components/textRoom";
import { tallRoom } from "@/components/textRoomModel";
import { Track, TrackLabel } from "@/components/parts/Track";
import { Arriving } from "@/components/rooms/Arriving";
import { roomLayout } from "@/components/rooms/roomLayout";
import { RoomStage, type ActionWas } from "@/components/rooms/RoomStage";
import { Seats } from "@/components/rooms/Seats";
import type { LocalMode, TableSetup } from "@/components/rooms/useTableSetup";
import { useAuth } from "@/context/AuthContext";
import { useOrientedWindow } from "@/lib/device/orientation";
import { firstTargetFor, MATCH_LENGTHS, type GameMode } from "@/lib/game/gameEngine";
import { useTranslation } from "@/lib/i18n";
import { MATCH_LENGTH_TITLE, matchLengthDetail } from "@/lib/matchLengthLabel";
import { modeLabel } from "@/lib/modeLabel";

const COUNTS = [2, 3, 4] as const;
const GAME_MODES: readonly GameMode[] = ["free_for_all", "teams"];

/**
 * Setting a table on this phone, inside its card. Home draws it while the camera is on its way (`flight`),
 * the lobby's own route once it has arrived: the two are the same picture.
 */
export function TableRoom({
  mode,
  setup,
  flight = null,
  was = null,
  ready,
  success = true,
  onBack,
  onStart,
}: {
  mode: LocalMode;
  setup: TableSetup;
  flight?: Flight | null;
  was?: ActionWas | null;
  ready: boolean;
  /** Pressing start deals at once, rather than asking something first. */
  success?: boolean;
  onBack: () => void;
  onStart: () => void;
}) {
  const { t } = useTranslation();
  const window = useOrientedWindow();
  const insets = useSafeAreaInsets();
  const room = tallRoom(roomLayout(window, insets), useTextRoom());
  const { k, rows } = room;
  const { user } = useAuth();
  const count = setup.players.length;

  const formats = MATCH_LENGTHS.map((length) => {
    const label = t(MATCH_LENGTH_TITLE[length]);
    const spoken = matchLengthDetail(length, count, t);
    // One round is played to nothing, and its name says so.
    const detail = length === "single" ? undefined : t("lobby.formatTarget", { target: firstTargetFor(count, length) });
    return { value: length, label, detail, a11yLabel: t("lobby.formatA11yLabel", { format: label, detail: spoken }) };
  });
  const row = (i: 0 | 1 | 2, label: string, track: ReactNode) => (
    <Arriving beat={`row${i}`} x={rows[i].track.x} y={rows[i].labelY}>
      <TrackLabel k={k}>{label}</TrackLabel>
      <View style={{ position: "absolute", left: 0, top: rows[i].track.y - rows[i].labelY }}>{track}</View>
    </Arriving>
  );
  const at = (i: 0 | 1 | 2) => ({ width: rows[i].track.w, height: rows[i].track.h, k });

  return (
    <RoomStage
      mode={mode}
      layout={room}
      title={t(mode === "offline" ? "lobby.titleVsBot" : "lobby.titlePassPlay")}
      titleWas={t(HOME_MODES[mode].title)}
      flight={flight}
      was={was}
      action={{ text: t("lobby.start"), disabled: !ready, feedback: success ? "success" : "light", onPress: onStart }}
      crossed
      onBack={onBack}
    >
      <View testID="room-options" pointerEvents="box-none" style={StyleSheet.absoluteFill}>
        {row(0, t("lobby.formatLabel"), <Track options={formats} value={setup.matchLength} onChange={setup.setMatchLength} {...at(0)} />)}
        {row(1, t(setup.gameMode === "teams" ? "room.teamsNeedFour" : "lobby.modeLabel"), <Track options={GAME_MODES.map((value) => ({ value, label: modeLabel(value, t) }))} value={setup.gameMode} onChange={setup.setGameMode} {...at(1)} />)}
        {row(
          2,
          t("lobby.playerCountLabel"),
          <Track
            options={COUNTS.map((n) => ({ value: n, label: String(n), a11yLabel: t("lobby.playerCountOptionA11yLabel", { n }) }))}
            value={count as (typeof COUNTS)[number]}
            onChange={setup.setCount}
            {...at(2)}
          />
        )}
      </View>
      <Seats
        me={mode === "offline" && !user ? t("gameShared.you") : undefined}
        players={setup.players}
        gameMode={setup.gameMode}
        pairNames={mode === "offline" ? [t("scorePill.us"), t("scorePill.them")] : undefined}
        box={room.seats}
        k={k}
        home={flight && { home: homeLayout(window, insets), hero: mode === "offline" }}
        onPersonality={setup.setPersonality}
      />
    </RoomStage>
  );
}
