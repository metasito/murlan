import React from "react";
import { StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { homeLayout } from "@/components/homeCardField";
import { WAYS_TO_PLAY } from "@/components/homeMenuModel";
import { HOME_MODES } from "@/components/homeModes";
import type { Flight } from "@/components/parts/camera";
import { useTextRoom } from "@/components/textRoom";
import { tallRoom } from "@/components/textRoomModel";
import { Track } from "@/components/parts/Track";
import { Arriving } from "@/components/rooms/Arriving";
import { placesLayout } from "@/components/rooms/placesLayout";
import { QUICK_MODES, quickModeOf } from "@/components/rooms/quickModes";
import { RoomLine, RoomWords } from "@/components/rooms/RoomLine";
import { RoomStage, type ActionWas } from "@/components/rooms/RoomStage";
import { Seats } from "@/components/rooms/Seats";
import { TableTrack } from "@/components/rooms/TableTrack";
import type { LocalMode, TableSetup } from "@/components/rooms/useTableSetup";
import { useAuth } from "@/context/AuthContext";
import { useOrientedWindow } from "@/lib/device/orientation";
import { MATCH_LENGTHS } from "@/lib/game/gameEngine";
import { useTranslation } from "@/lib/i18n";
import { MATCH_LENGTH_TITLE, matchLengthDetail } from "@/lib/matchLengthLabel";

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
  const room = tallRoom(placesLayout(window, insets), useTextRoom());
  const { k, table, format, line, lineK } = room;
  const { user } = useAuth();
  const count = setup.players.length;
  const id = quickModeOf(count, setup.gameMode);
  const formats = MATCH_LENGTHS.map((length) => {
    const label = t(MATCH_LENGTH_TITLE[length]);
    return { value: length, label, a11yLabel: t("lobby.formatA11yLabel", { format: label, detail: matchLengthDetail(length, count, t) }) };
  });

  return (
    <RoomStage
      mode={mode}
      layout={room}
      title={t(mode === "offline" ? "lobby.titleVsBot" : "lobby.titlePassPlay")}
      titleWas={t(HOME_MODES[mode].title)}
      flight={flight}
      was={was}
      action={{ text: t("lobby.start"), short: t("lobby.startShort"), disabled: !ready, feedback: success ? "success" : "light", onPress: onStart }}
      crossed
      onBack={onBack}
    >
      <View testID="room-options" pointerEvents="box-none" style={StyleSheet.absoluteFill}>
        <Arriving beat="row0" x={table.x} y={table.y}>
          <TableTrack value={id} onChange={(next) => setup.setTable(QUICK_MODES[next])} width={table.w} height={table.h} k={k} />
        </Arriving>
        <Arriving beat="row1" x={format.x} y={format.y}>
          <Track options={formats} value={setup.matchLength} onChange={setup.setMatchLength} width={format.w} height={format.h} k={k} a11yLabel={t("lobby.formatLabel")} />
        </Arriving>
      </View>
      <Seats
        me={mode === "offline" && !user ? t("gameShared.you") : undefined}
        players={setup.players}
        gameMode={setup.gameMode}
        layout={room}
        home={flight && { home: homeLayout(window, insets), way: WAYS_TO_PLAY.indexOf(mode), hero: mode === "offline" }}
        onPersonality={setup.setPersonality}
      />
      <RoomLine box={line}>
        <RoomWords k={lineK} lines={room.landscape ? 1 : 2}>{`${t(QUICK_MODES[id].desc)} · ${matchLengthDetail(setup.matchLength, count, t)}`}</RoomWords>
      </RoomLine>
    </RoomStage>
  );
}
