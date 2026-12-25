import React, { type ComponentProps, type ReactNode } from "react";
import { StyleSheet, Text, View } from "react-native";
import Animated, { FadeInDown } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { CARD_TALL, homeLayout } from "@/components/homeCardField";
import { HOME_MODES } from "@/components/homeModes";
import { fitSize } from "@/components/nameFit";
import type { Flight } from "@/components/parts/camera";
import { figureOf, TEAM_SLOTS } from "@/components/parts/figureModel";
import { GoldButton } from "@/components/parts/GoldButton";
import { Mark } from "@/components/parts/Note";
import { SlabKey, SlabText } from "@/components/parts/Slab";
import { useTextRoom } from "@/components/textRoom";
import { tallRoom } from "@/components/textRoomModel";
import { Track, TrackLabel } from "@/components/parts/Track";
import { Arriving } from "@/components/rooms/Arriving";
import { CodeTiles } from "@/components/rooms/CodeTiles";
import { FlyingObject } from "@/components/rooms/FlyingObject";
import { hubLayout } from "@/components/rooms/hubLayout";
import { Places, type PlaceView } from "@/components/rooms/Places";
import { QUICK_MODE_IDS, QUICK_MODES, shortLabel, type QuickModeId } from "@/components/rooms/quickModes";
import { SEATS } from "@/components/rooms/roomLayout";
import { RoomWords } from "@/components/rooms/RoomLine";
import { RoomStage, type ActionWas } from "@/components/rooms/RoomStage";
import { useAuth } from "@/context/AuthContext";
import { usePrefersReducedMotion } from "@/lib/accessibility";
import { useOrientedWindow } from "@/lib/device/orientation";
import { teamForSeat } from "@/lib/game/gameEngine";
import { useTranslation } from "@/lib/i18n";
import { Font, Menu, Motion, Spacing } from "@/lib/theme";
import { ROOM_CODE_LENGTH } from "@/shared/roomCode";
import { boxStyle } from "@/components/boxStyle";

/** What stands over a half, in a track label's own measure, as large as its half has room for. */
const HEAD = { size: 18, least: 14, letter: 0.5 };
const headline = (words: string, room: number, k: number) => fitSize(words.length, room, { letter: HEAD.letter, least: HEAD.least, full: HEAD.size * Math.max(1, k) }) / HEAD.least;

const WORDS = 20;
const WATCH = 16;
const LEAST_GAP = 10;
const MOST_GAP = 18;

/** Playing with friends: the two links have come apart, and one half opens a table while the other takes the code of one. */
export function HubRoom({
  table,
  onTable,
  code = "",
  onCode = () => {},
  field,
  wrong,
  notice,
  flight = null,
  was = null,
  onBack,
  onCreate,
  onJoin = () => {},
  onWatch = () => {},
}: {
  /** The table a new room is opened for. */
  table: QuickModeId;
  onTable: (table: QuickModeId) => void;
  code?: string;
  onCode?: (code: string) => void;
  /** The code's own way to be sent. */
  field?: ComponentProps<typeof CodeTiles>["field"];
  /** Why the code opened nothing. */
  wrong?: string;
  /** What is happening, or has gone wrong. */
  notice?: ReactNode;
  flight?: Flight | null;
  was?: ActionWas | null;
  onBack: () => void;
  onCreate: () => void;
  onJoin?: () => void;
  onWatch?: () => void;
}) {
  const { t } = useTranslation();
  const window = useOrientedWindow();
  const insets = useSafeAreaInsets();
  const layout = tallRoom(hubLayout(window, insets), useTextRoom());
  const { k, create, join } = layout;
  const home = flight && homeLayout(window, insets);
  const me = useAuth().user?.username ?? "";
  const { maxPlayers, gameMode, desc } = QUICK_MODES[table];
  const teams = gameMode === "teams";
  const w = Math.min(create.places.h / CARD_TALL, (create.places.w - (SEATS - 1) * LEAST_GAP * k) / SEATS);
  const row = {
    ...layout,
    landscape: true,
    places: { ...create.places, rowH: 0, span: create.places.w, w, gap: Math.min(MOST_GAP * k, (create.places.w - SEATS * w) / (SEATS - 1)), nameY: 0, nameSize: 0, keyY: create.places.h, keyH: 0 },
  };
  const places = Array.from({ length: maxPlayers }, (_, seat): PlaceView =>
    seat === 0 ? { id: "me", player: { name: me, look: figureOf(me) }, a11yLabel: me, team: teamForSeat(0, maxPlayers, gameMode) ?? undefined } : { id: String(seat), a11yLabel: t("room.waitingSeat") }
  );
  const typed = code.length === ROOM_CODE_LENGTH;
  const reduceMotion = usePrefersReducedMotion();
  const why = t("onlineLobby.roomCodeA11yHint");
  const words = WRONG * Math.max(1, k);
  return (
    <RoomStage
      mode="friends"
      layout={layout}
      title={t("onlineLobby.title")}
      titleWas={t(HOME_MODES.friends.title)}
      flight={flight}
      was={was}
      action={{ text: t("onlineLobby.createRoom"), tone: typed ? "quiet" : undefined, feedback: "medium", onPress: onCreate }}
      onBack={onBack}
    >
      {home && flight && <FlyingObject mode="friends" home={home} flight={flight} />}
      <Arriving beat="words" x={create.places.x} y={create.labelY}>
        <TrackLabel k={headline(t(desc), create.places.w, k)}>{t(desc)}</TrackLabel>
      </Arriving>
      <Places layout={row} places={places} slots={teams ? TEAM_SLOTS : undefined} pairs={teams} from={home && { home, mine: 0 }} />
      <Arriving beat="row0" x={create.track.x} y={create.track.y}>
        <Track
          options={QUICK_MODE_IDS.map((id) => ({ value: id, label: shortLabel(id, t), a11yLabel: t(QUICK_MODES[id].label) }))}
          value={table}
          onChange={onTable}
          width={create.track.w}
          height={create.track.h}
          k={k}
          a11yLabel={t("lobby.playerCountLabel")}
        />
      </Arriving>
      <Arriving beat="words" x={join.x} y={join.labelY}>
        <TrackLabel k={headline(t("onlineLobby.joinRoomTitle"), join.w, k)}>{t("onlineLobby.joinRoomTitle")}</TrackLabel>
      </Arriving>
      <CodeTiles box={join.code} k={k} value={code} onChange={onCode} field={field} wrong={wrong} open={!flight} label={t("onlineLobby.roomCodeA11yLabel")} hint={why} />
      {typed ? (
        <>
          <Animated.View entering={reduceMotion ? undefined : FadeInDown.duration(Motion.duration.shift)} style={[styles.at, boxStyle(join.watch)]}>
            <SlabKey k={k} label={t("onlineLobby.watch")} hint={t("onlineLobby.watchA11yHint")} feedback="medium" onPress={onWatch} style={styles.fill}>
              <SlabText size={WATCH * k}>{t("onlineLobby.watch")}</SlabText>
            </SlabKey>
          </Animated.View>
          <Animated.View entering={reduceMotion ? undefined : FadeInDown.duration(Motion.duration.shift)} style={[styles.at, boxStyle(join.enter)]}>
            <GoldButton text={t("onlineLobby.enter")} size={WORDS * k} k={k} feedback="medium" onPress={onJoin} style={styles.fill} />
          </Animated.View>
        </>
      ) : null}
      {!typed || wrong ? (
        <Arriving beat="words" x={join.hint.x} y={join.hint.y} style={[styles.notice, { width: join.hint.w, height: join.hint.h }]}>
          {wrong ? (
            <View style={styles.wrong}>
              <Mark of="wrong" />
              <Text accessibilityRole="alert" numberOfLines={2} style={[styles.wrongWords, { fontSize: words, lineHeight: words * WRONG_LEADING }]}>{wrong}</Text>
            </View>
          ) : (
            <RoomWords k={k}>{why}</RoomWords>
          )}
        </Arriving>
      ) : null}
      {notice ? <View style={[styles.at, styles.notice, { left: layout.notice.x, top: layout.notice.y, width: layout.notice.w, minHeight: layout.notice.h }]}>{notice}</View> : null}
    </RoomStage>
  );
}

const WRONG = 16;
const WRONG_LEADING = 1.25;

const styles = StyleSheet.create({
  at: { position: "absolute" },
  notice: { justifyContent: "center" },
  fill: { flex: 1 },
  wrong: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: Spacing.sm },
  wrongWords: { flexShrink: 1, fontFamily: Font.title, color: Menu.words },
});
