import React, { useEffect, useRef } from "react";
import { StyleSheet, View } from "react-native";
import Animated, { FadeIn, FadeOut } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { homeLayout } from "@/components/homeCardField";
import { HOME_MODES } from "@/components/homeModes";
import type { Flight } from "@/components/parts/camera";
import { figureOf, TEAM_SLOTS } from "@/components/parts/figureModel";
import { useTextRoom } from "@/components/textRoom";
import { tallRoom } from "@/components/textRoomModel";
import { Arriving } from "@/components/rooms/Arriving";
import { FlyingObject } from "@/components/rooms/FlyingObject";
import { Places, type PlaceView } from "@/components/rooms/Places";
import { placesLayout } from "@/components/rooms/placesLayout";
import { QUICK_MODES, type QuickModeId } from "@/components/rooms/quickModes";
import { RoomLine, RoomWords } from "@/components/rooms/RoomLine";
import { RoomStage, type ActionWas } from "@/components/rooms/RoomStage";
import { TableTrack } from "@/components/rooms/TableTrack";
import { useAuth } from "@/context/AuthContext";
import { usePrefersReducedMotion } from "@/lib/accessibility";
import { useOrientedWindow } from "@/lib/device/orientation";
import { teamForSeat } from "@/lib/game/gameEngine";
import { useTranslation } from "@/lib/i18n";
import { Motion } from "@/lib/theme";
import { boxStyle } from "@/components/boxStyle";

/** The second of two quick taps on the key that starts lands on the one that has taken its place: for this long it calls nothing off. A finger's own time, not a movement's. */
const DOUBLE_TAP_MS = 350;

/**
 * Looking for a match, inside the globe: its suits have come apart and each is a place at the table. While players are
 * looked for the light goes round the empty ones, and nothing else in the room moves or can be pressed but the way out.
 */
export function QuickRoom({
  mode,
  onMode,
  searching = false,
  refused,
  link = null,
  flight = null,
  was = null,
  onBack,
  onSearch,
  onCancel,
}: {
  mode: QuickModeId;
  onMode: (mode: QuickModeId) => void;
  searching?: boolean;
  /** Why the search came to nothing. */
  refused?: string;
  /** What is to be said about the line to the server, and whether it is given up on for now. */
  link?: { words: string | null; silent: boolean } | null;
  flight?: Flight | null;
  was?: ActionWas | null;
  onBack: () => void;
  onSearch: () => void;
  onCancel?: () => void;
}) {
  const { t } = useTranslation();
  const window = useOrientedWindow();
  const insets = useSafeAreaInsets();
  const layout = tallRoom(placesLayout(window, insets), useTextRoom());
  const home = flight && homeLayout(window, insets);
  const me = useAuth().user?.username ?? "";
  const reduceMotion = usePrefersReducedMotion();
  const { maxPlayers, gameMode, label, desc } = QUICK_MODES[mode];
  const teams = gameMode === "teams";
  const places = Array.from({ length: maxPlayers }, (_, seat): PlaceView => {
    const team = teamForSeat(seat, maxPlayers, gameMode) ?? undefined;
    return seat === 0 ? { id: "me", player: { name: me, look: figureOf(me) }, words: me, team } : { id: String(seat), team, a11yLabel: t("room.waitingSeat") };
  });
  const appears = reduceMotion ? undefined : FadeIn.duration(Motion.duration.shift);
  const goes = reduceMotion ? undefined : FadeOut.duration(Motion.duration.tap);
  const { choices, line, lineK, k } = layout;
  const began = useRef(-Infinity);
  useEffect(() => {
    if (searching) began.current = performance.now();
  }, [searching]);
  const cancel = () => {
    if (performance.now() - began.current >= DOUBLE_TAP_MS) (onCancel ?? onBack)();
  };
  return (
    <RoomStage
      mode="online"
      layout={layout}
      title={t("quickmatch.title")}
      titleWas={t(HOME_MODES.online.title)}
      flight={flight}
      was={was}
      action={
        searching
          ? { text: t("common.cancel"), tone: "red", onPress: cancel }
          : { text: t(refused || link?.silent ? "common.retry" : "quickmatch.start"), label: refused || link?.silent ? undefined : `${t("quickmatch.start")}. ${t("quickmatch.modeCardA11yLabel", { mode: t(label), description: t(desc) })}`, feedback: "medium", onPress: onSearch }
      }
      onBack={onBack}
    >
      {home && flight && <FlyingObject mode="online" home={home} flight={flight} />}
      <Places layout={layout} places={places} slots={teams ? TEAM_SLOTS : undefined} pairs={teams} seeking={searching} from={home && { home, mine: 0 }} />
      <RoomLine box={line}>
        <RoomWords k={lineK} role={refused || link?.words ? "alert" : undefined}>
          {refused ?? link?.words ?? t(teams ? "room.unrankedFormat" : "room.rankedFormat", { mode: t(desc) })}
        </RoomWords>
      </RoomLine>
      {searching ? !link?.silent && (
        <Animated.View entering={appears} exiting={goes} style={[styles.said, boxStyle(choices)]} accessibilityLiveRegion="polite">
          <RoomWords k={k} large lines={1}>{t("quickmatch.searching")}</RoomWords>
          <RoomWords k={lineK}>{t("quickmatch.searchingSubtitle")}</RoomWords>
        </Animated.View>
      ) : (
        <Arriving beat="row1" x={choices.x} y={choices.y}>
          <View testID="quickmatch-modes">
            <TableTrack value={mode} onChange={onMode} width={choices.w} height={choices.h} k={k} />
          </View>
        </Arriving>
      )}
    </RoomStage>
  );
}

const styles = StyleSheet.create({
  said: { position: "absolute", justifyContent: "center" },
});
