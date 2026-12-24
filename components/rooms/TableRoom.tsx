import React, { type ReactNode } from "react";
import { StyleSheet, Text, View } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import Animated, { useAnimatedStyle } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { homeLayout } from "@/components/homeCardField";
import { HOME_MODES } from "@/components/homeModes";
import { matchLengthDetail } from "@/components/lobbyPickers";
import { beatAt, type Flight } from "@/components/parts/camera";
import { GoldButton, GoldText } from "@/components/parts/GoldButton";
import { Room } from "@/components/parts/Room";
import { SlabKey } from "@/components/parts/Slab";
import { Track, TrackLabel } from "@/components/parts/Track";
import { Arriving, FlightProvider } from "@/components/rooms/Arriving";
import { ROOM_TITLE_LEADING, roomLayout, type RoomLayout } from "@/components/rooms/roomLayout";
import { Seats } from "@/components/rooms/Seats";
import type { LocalMode, TableSetup } from "@/components/rooms/useTableSetup";
import { useAuth } from "@/context/AuthContext";
import { RoomModeProvider } from "@/components/roomMode";
import { a11yHidden } from "@/lib/a11y";
import { useOrientedWindow } from "@/lib/device/orientation";
import { firstTargetFor, MATCH_LENGTHS, type GameMode } from "@/lib/game/gameEngine";
import { useTranslation } from "@/lib/i18n";
import { MATCH_LENGTH_TITLE } from "@/lib/matchLengthLabel";
import { modeLabel } from "@/lib/modeLabel";
import { Font, IconSize, Menu, TABLE_FONT_SCALE_MAX, Enamel } from "@/lib/theme";

const COUNTS = [2, 3, 4] as const;
const GAME_MODES: readonly GameMode[] = ["free_for_all", "teams"];
const ACTION_SIZE = 22;
/** How deep the inside stands before the camera is there. */
const INSIDE_FROM = 0.16;

const mix = (a: number, b: number, t: number) => {
  "worklet";
  return a + (b - a) * t;
};
const between = (v: number, from: number, to: number) => {
  "worklet";
  return Math.min(1, Math.max(0, (v - from) / (to - from)));
};

function Title({ text, was, flight, room }: { text: string; was: string; flight: Flight | null; room: RoomLayout }) {
  const { title } = room;
  const words = homeLayout(useOrientedWindow(), useSafeAreaInsets()).words;
  const moving = useAnimatedStyle(() => {
    const e = flight ? beatAt("title", flight.clock.get(), flight.heading.get()) : 1;
    return { transform: [{ translateX: mix(words.x - title.x, 0, e) }, { translateY: mix(words.y - title.y, 0, e) }, { scale: mix(words.title / title.size, 1, e) }] };
  });
  const same = was === text;
  const now = useAnimatedStyle(() => ({ opacity: !flight || same ? 1 : between(beatAt("title", flight.clock.get(), flight.heading.get()), 0.12, 0.3) }));
  const before = useAnimatedStyle(() => ({ opacity: flight && !same ? 1 - between(beatAt("title", flight.clock.get(), flight.heading.get()), 0.04, 0.2) : 0 }));
  const letters = [styles.title, { fontSize: title.size, lineHeight: title.size * ROOM_TITLE_LEADING }];
  return (
    <Animated.View style={[styles.titleBox, { left: title.x, top: title.y, width: title.w }, moving]}>
      <Animated.View style={now}>
        <Text accessibilityRole="header" numberOfLines={1} adjustsFontSizeToFit maxFontSizeMultiplier={TABLE_FONT_SCALE_MAX} style={letters}>
          {text}
        </Text>
      </Animated.View>
      {flight && !same ? (
        <Animated.View style={[StyleSheet.absoluteFill, before]} {...a11yHidden()}>
          <Text numberOfLines={1} maxFontSizeMultiplier={TABLE_FONT_SCALE_MAX} style={letters}>{was}</Text>
        </Animated.View>
      ) : null}
    </Animated.View>
  );
}

/** What home's button says before the camera moves, set as it is there. */
export interface ActionWas {
  text: string;
  size: number;
  lines: number;
}

function Action({ text, was, flight, room, disabled, onPress, success }: { text: string; was: ActionWas | null; flight: Flight | null; room: RoomLayout; disabled: boolean; onPress: () => void; success: boolean }) {
  const from = homeLayout(useOrientedWindow(), useSafeAreaInsets()).action;
  const { action: to, k } = room;
  const arc = 16 * k;
  const box = useAnimatedStyle(() => {
    const e = flight ? beatAt("action", flight.clock.get(), flight.heading.get()) : 1;
    return {
      width: mix(from.w, to.w, e),
      height: mix(from.h, to.h, e),
      transform: [{ translateX: mix(from.x, to.x, e) }, { translateY: mix(from.y, to.y, e) + Math.sin(Math.PI * e) * arc }],
    };
  });
  const now = useAnimatedStyle(() => ({ opacity: flight ? between(beatAt("action", flight.clock.get(), flight.heading.get()), 0.475, 0.6) : 1 }));
  const before = useAnimatedStyle(() => ({ opacity: flight ? 1 - between(beatAt("action", flight.clock.get(), flight.heading.get()), 0.325, 0.45) : 0 }));
  return (
    <Animated.View style={[styles.action, box]}>
      <GoldButton text={text} size={ACTION_SIZE * k} k={k} onPress={onPress} disabled={disabled} feedback={success ? "success" : "light"} style={styles.fill}>
        <Animated.View style={now}>
          <GoldText text={text} size={ACTION_SIZE * k} color={disabled ? Enamel.off.ink : undefined} />
        </Animated.View>
        {flight && was ? (
          <Animated.View style={[StyleSheet.absoluteFill, styles.middle, before]}>
            <GoldText text={was.text} size={was.size} lines={was.lines} />
          </Animated.View>
        ) : null}
      </GoldButton>
    </Animated.View>
  );
}

function Inside({ mode, flight }: { mode: LocalMode; flight: Flight | null }) {
  const deep = useAnimatedStyle(() => {
    if (!flight) return { opacity: 1, transform: [{ scale: 1 }] };
    const clock = flight.clock.get();
    const heading = flight.heading.get();
    return { opacity: beatAt("room", clock, heading), transform: [{ scale: 1 - (1 - beatAt("dolly", clock, heading)) * INSIDE_FROM }] };
  });
  return (
    <Animated.View style={[StyleSheet.absoluteFill, deep]} pointerEvents="none">
      <Room mode={mode} />
    </Animated.View>
  );
}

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
  children,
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
  children?: ReactNode;
}) {
  const { t } = useTranslation();
  const window = useOrientedWindow();
  const insets = useSafeAreaInsets();
  const room = roomLayout(window, insets);
  const { k, rows, back } = room;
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
    <RoomModeProvider mode={mode}>
      <FlightProvider value={flight}>
        <View style={styles.wholeRoom}>
          <Inside mode={mode} flight={flight} />
          <Arriving beat="back" x={back.x} y={back.y} door style={{ width: back.w, height: back.h }}>
            <SlabKey k={k} label={t("common.back")} onPress={onBack} style={styles.fill}>
              <Ionicons name="chevron-back-outline" size={IconSize.l} color={Enamel.slab.ink} {...a11yHidden()} />
            </SlabKey>
          </Arriving>
          <View testID="room-options" pointerEvents="box-none" style={StyleSheet.absoluteFill}>
            {row(0, t("lobby.formatLabel"), <Track options={formats} value={setup.matchLength} onChange={setup.setMatchLength} {...at(0)} />)}
            {row(
              1,
              t("lobby.modeLabel"),
              <Track options={GAME_MODES.map((value) => ({ value, label: modeLabel(value, t) }))} value={setup.gameMode} onChange={setup.setGameMode} {...at(1)} />
            )}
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
            players={setup.players}
            gameMode={setup.gameMode}
            box={room.seats}
            k={k}
            home={flight && { home: homeLayout(window, insets), hero: mode === "offline", face: !!user }}
            onCount={setup.setCount}
            onPersonality={setup.setPersonality}
          />
          <Title text={t(mode === "offline" ? "lobby.titleVsBot" : "lobby.titlePassPlay")} was={t(HOME_MODES[mode].title)} flight={flight} room={room} />
          <Action text={t("lobby.start")} was={was} flight={flight} room={room} disabled={!ready} onPress={onStart} success={success} />
          {children}
        </View>
      </FlightProvider>
    </RoomModeProvider>
  );
}

const styles = StyleSheet.create({
  wholeRoom: { ...StyleSheet.absoluteFill, overflow: "hidden", pointerEvents: "box-none" },
  fill: { flex: 1 },
  titleBox: { position: "absolute", transformOrigin: "0% 0%" },
  title: { fontFamily: Font.display, color: Menu.words },
  action: { position: "absolute", left: 0, top: 0 },
  middle: { alignItems: "center", justifyContent: "center" },
});
