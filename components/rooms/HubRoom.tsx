import React, { type ComponentProps, type ReactNode } from "react";
import { StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { CARD_TALL, homeLayout } from "@/components/homeCardField";
import { HOME_MODES } from "@/components/homeModes";
import { fitStep } from "@/components/nameFit";
import type { Flight } from "@/components/parts/camera";
import { figureOf, TEAM_SLOTS } from "@/components/parts/figureModel";
import { GoldButton } from "@/components/parts/GoldButton";
import { Mark } from "@/components/parts/Note";
import { SlabKey, SlabText } from "@/components/parts/Slab";
import { useTextRoom } from "@/components/textRoom";
import { tallRoom } from "@/components/textRoomModel";
import { Arriving } from "@/components/rooms/Arriving";
import { CodeTiles } from "@/components/rooms/CodeTiles";
import { FlyingObject } from "@/components/rooms/FlyingObject";
import { hubLayout, type HubPanel } from "@/components/rooms/hubLayout";
import { Taken } from "@/components/rooms/leaving";
import { Places, type PlaceView } from "@/components/rooms/Places";
import { QUICK_MODES, type QuickModeId } from "@/components/rooms/quickModes";
import { SEATS } from "@/components/rooms/placesLayout";
import { TableTrack } from "@/components/rooms/TableTrack";
import { RoomWords } from "@/components/rooms/RoomLine";
import { RoomStage, type ActionWas } from "@/components/rooms/RoomStage";
import { useAuth } from "@/context/AuthContext";
import { useOrientedWindow } from "@/lib/device/orientation";
import { teamForSeat } from "@/lib/game/gameEngine";
import { useTranslation } from "@/lib/i18n";
import { EnamelEdge, Font, FontSize, Menu, Spacing, SunkRoom, TEXT_FIT_MIN_SCALE } from "@/lib/theme";
import { ROOM_CODE_LENGTH } from "@/shared/roomCode";

const TITLE = { size: 22, letter: 0.62, leading: 1.3 };
const LINE = 16;
const LINE_LEADING = 1.25;
const LEAST_GAP = 10;
const MOST_GAP = 18;
const CORNER = 20;

/** Playing with friends: the two links have come apart, and one panel opens a table while the other takes the code of one. */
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
  const large = Math.max(1, k);
  const home = flight && homeLayout(window, insets);
  const me = useAuth().user?.username ?? "";
  const { maxPlayers, gameMode } = QUICK_MODES[table];
  const teams = gameMode === "teams";
  const { thing } = create;
  const w = Math.min(thing.h / CARD_TALL, (thing.w - (SEATS - 1) * LEAST_GAP * k) / SEATS);
  const row = {
    ...layout,
    landscape: true,
    places: { ...thing, y: thing.y + (thing.h - w * CARD_TALL) / 2, rowH: 0, span: thing.w, w, gap: Math.min(MOST_GAP * k, (thing.w - SEATS * w) / (SEATS - 1)), nameY: 0, nameSize: 0, keyY: w * CARD_TALL, keyH: 0 },
  };
  const places = Array.from({ length: maxPlayers }, (_, seat): PlaceView =>
    seat === 0 ? { id: "me", player: { name: me, look: figureOf(me) }, a11yLabel: me, team: teamForSeat(0, maxPlayers, gameMode) ?? undefined } : { id: String(seat), a11yLabel: t("room.waitingSeat") }
  );
  const typed = code.length === ROOM_CODE_LENGTH;
  const typing = t("onlineLobby.roomCodeA11yHint");
  const titles = [t("onlineLobby.createRoomTitle"), t("onlineLobby.joinRoomTitle")];
  const heading = Math.min(...titles.map((title) => fitStep(title.length, create.head.w / large, { letter: TITLE.letter, least: FontSize.md, full: TITLE.size }))) * large;
  const titleH = Math.max(create.head.h, heading * TITLE.leading);
  const words = LINE * large;
  const panelOf = ({ panel, head }: HubPanel, title: string) => (
    <Arriving beat="words" x={panel.x} y={panel.y}>
      <View style={[styles.panel, { width: panel.w, height: panel.h, borderRadius: CORNER * k }]}>
        <Text accessibilityRole="header" numberOfLines={1} style={[styles.title, { top: head.y - panel.y - (titleH - head.h) / 2, fontSize: heading, lineHeight: titleH }]} adjustsFontSizeToFit minimumFontScale={TEXT_FIT_MIN_SCALE}>{title}</Text>
      </View>
    </Arriving>
  );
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
      {panelOf(create, titles[0])}
      {panelOf(join, titles[1])}
      <Arriving beat="words" x={layout.or.x} y={layout.or.y} style={[styles.or, { width: layout.or.w, height: layout.or.h }]}>
        <Text style={[styles.orWord, { fontSize: words }]}>{t("onlineLobby.or")}</Text>
      </Arriving>
      <Places layout={row} places={places} slots={teams ? TEAM_SLOTS : undefined} pairs={teams} from={home && { home, mine: 0 }} />
      <Arriving beat="row0" x={create.row.x} y={create.row.y}>
        <TableTrack value={table} onChange={onTable} width={create.row.w} height={create.row.h} k={k} />
      </Arriving>
      <Taken name="code" at={join.thing} />
      <CodeTiles box={join.thing} k={k} value={code} onChange={onCode} field={field} wrong={wrong} open={!flight} label={t("onlineLobby.roomCodeA11yLabel")} hint={typing} />
      <Arriving beat="words" x={join.row.x} y={join.row.y} style={[styles.said, { width: join.row.w, height: join.row.h }]}>
        {wrong ? (
          <View style={styles.wrong}>
            <Mark of="wrong" />
            <Text accessibilityRole="alert" numberOfLines={2} style={[styles.wrongWords, { fontSize: words, lineHeight: words * LINE_LEADING }]} adjustsFontSizeToFit minimumFontScale={TEXT_FIT_MIN_SCALE}>{wrong}</Text>
          </View>
        ) : (
          notice ?? <RoomWords k={large}>{typed ? t("onlineLobby.codeWhole") : typing}</RoomWords>
        )}
      </Arriving>
      <Arriving beat="action" x={join.watch.x} y={join.watch.y} style={{ width: join.watch.w, height: join.watch.h }}>
        <SlabKey k={k} label={t("onlineLobby.watch")} hint={t("onlineLobby.watchA11yHint")} feedback="medium" disabled={!typed} onPress={onWatch} style={styles.fill} paired>
          <SlabText size={FontSize.md * large}>{t("onlineLobby.watch")}</SlabText>
        </SlabKey>
      </Arriving>
      <Arriving beat="action" x={join.enter.x} y={join.enter.y} style={{ width: join.enter.w, height: join.enter.h }}>
        <GoldButton text={t("onlineLobby.enter")} size={FontSize.xl * large} k={k} feedback="medium" disabled={!typed} onPress={onJoin} style={styles.fill} />
      </Arriving>
    </RoomStage>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  panel: { backgroundColor: SunkRoom.tray, boxShadow: EnamelEdge.tray(false) },
  title: { position: "absolute", left: 0, right: 0, textAlign: "center", fontFamily: Font.display, color: Menu.words },
  or: { alignItems: "center", justifyContent: "center" },
  orWord: { fontFamily: Font.textStrong, color: Menu.line },
  said: { alignItems: "center", justifyContent: "center" },
  wrong: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: Spacing.sm },
  wrongWords: { flexShrink: 1, fontFamily: Font.title, color: Menu.words },
});
