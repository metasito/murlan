import React, { type ReactNode } from "react";
import { StyleSheet, Text, View } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import Animated, { useAnimatedStyle } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { homeLayout, type Box } from "@/components/homeCardField";
import type { HomeMode } from "@/components/homeMenuModel";
import { beatAt, type Flight } from "@/components/parts/camera";
import { GoldButton, GoldText } from "@/components/parts/GoldButton";
import { Room } from "@/components/parts/Room";
import { SlabKey } from "@/components/parts/Slab";
import { useClearOfBanner } from "@/components/bannerSpace";
import { RoomModeProvider } from "@/components/roomMode";
import { Arriving, FlightProvider } from "@/components/rooms/Arriving";
import { LeavingProvider, useLeft } from "@/components/rooms/leaving";
import { ROOM_TITLE_LEADING } from "@/components/rooms/stageChrome";
import { TallRoom, useTextRoom } from "@/components/textRoom";
import { a11yHidden } from "@/lib/a11y";
import { useOrientedWindow } from "@/lib/device/orientation";
import type { UiFeedbackKind } from "@/lib/device/feedback";
import { useTranslation } from "@/lib/i18n";
import { Enamel, Font, IconSize, Menu } from "@/lib/theme";

/** Where a room has what every room has. */
export interface StageLayout {
  k: number;
  back: Box;
  title: { x: number; y: number; w: number; size: number };
  action: Box;
}

/** The one button of a room. */
export interface StageAction {
  text: string;
  /** Spoken instead of the text, which is part of it. */
  label?: string;
  hint?: string;
  tone?: "gold" | "quiet" | "red";
  disabled?: boolean;
  feedback?: UiFeedbackKind;
  testID?: string;
  /** A quieter line in the button's lower half, read out on its own. */
  note?: ReactNode;
  onPress: () => void;
}

const ACTION_SIZE = 22;
const UNDER = { share: 0.5, floor: 13 };
/** What does not fit on one line goes over two, smaller. */
const TWO_LINES = 0.76;
/** With a quieter line in its lower half, which is this much of the button and this far up. */
const NOTED = 0.78;
const NOTE_H = 0.36;
const NOTE_UP = 0.16;
const LETTER = 0.64;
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

function Title({ text, was, under, flight, room }: { text: string; was: string; under?: string; flight: Flight | null; room: StageLayout }) {
  const { title } = room;
  const words = homeLayout(useOrientedWindow(), useSafeAreaInsets()).words;
  const gone = useLeft();
  const moving = useAnimatedStyle(() => {
    const e = flight ? beatAt("title", flight.clock.get(), flight.heading.get()) : 1;
    return { opacity: gone ? 1 - gone.get() : 1, transform: [{ translateX: mix(words.x - title.x, 0, e) }, { translateY: mix(words.y - title.y, 0, e) }, { scale: mix(words.title / title.size, 1, e) }] };
  });
  const same = was === text;
  const now = useAnimatedStyle(() => ({ opacity: !flight || same ? 1 : between(beatAt("title", flight.clock.get(), flight.heading.get()), 0.12, 0.3) }));
  const before = useAnimatedStyle(() => ({ opacity: flight && !same ? 1 - between(beatAt("title", flight.clock.get(), flight.heading.get()), 0.04, 0.2) : 0 }));
  const underSize = Math.max(UNDER.floor, title.size * UNDER.share);
  const letters = [styles.title, { fontSize: title.size, lineHeight: title.size * ROOM_TITLE_LEADING }];
  return (
    <Animated.View style={[styles.titleBox, { left: title.x, top: title.y, width: title.w }, moving]}>
      <Animated.View style={now}>
        <Text accessibilityRole="header" numberOfLines={1} adjustsFontSizeToFit style={letters}>
          {text}
        </Text>
        {under ? (
          <Text numberOfLines={1} adjustsFontSizeToFit style={[styles.under, { fontSize: underSize, lineHeight: underSize * ROOM_TITLE_LEADING }]}>
            {under}
          </Text>
        ) : null}
      </Animated.View>
      {flight && !same ? (
        <Animated.View style={[StyleSheet.absoluteFill, before]} {...a11yHidden()}>
          <Text numberOfLines={1} style={letters}>{was}</Text>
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

function Action({ action, was, flight, room }: { action: StageAction; was: ActionWas | null; flight: Flight | null; room: StageLayout }) {
  const { text, label, hint, tone, disabled = false, feedback, testID, note, onPress } = action;
  const from = homeLayout(useOrientedWindow(), useSafeAreaInsets()).action;
  const { action: to, k } = room;
  const arc = 16 * k;
  const long = text.length * ACTION_SIZE * k * LETTER > to.w;
  const size = ACTION_SIZE * k * (note ? NOTED : long ? TWO_LINES : 1);
  const gone = useLeft();
  const box = useAnimatedStyle(() => {
    const e = flight ? beatAt("action", flight.clock.get(), flight.heading.get()) : 1;
    return {
      opacity: gone ? 1 - gone.get() : 1,
      width: mix(from.w, to.w, e),
      height: mix(from.h, to.h, e),
      transform: [{ translateX: mix(from.x, to.x, e) }, { translateY: mix(from.y, to.y, e) + Math.sin(Math.PI * e) * arc }],
    };
  });
  const now = useAnimatedStyle(() => ({ opacity: flight ? between(beatAt("action", flight.clock.get(), flight.heading.get()), 0.475, 0.6) : 1 }));
  const before = useAnimatedStyle(() => ({ opacity: flight ? 1 - between(beatAt("action", flight.clock.get(), flight.heading.get()), 0.325, 0.45) : 0 }));
  return (
    <Animated.View style={[styles.action, box]}>
      <GoldButton text={text} size={size} k={k} label={label} hint={hint} tone={tone} onPress={onPress} disabled={disabled} feedback={feedback} testID={testID} style={styles.fill}>
        <Animated.View style={[now, note ? { marginBottom: to.h * NOTE_H } : null]}>
          <GoldText text={text} size={size} lines={long && !note ? 2 : 1} color={Enamel[disabled ? "off" : (tone ?? "gold")].ink} />
        </Animated.View>
        {flight && was ? (
          <Animated.View style={[StyleSheet.absoluteFill, styles.middle, before]}>
            <GoldText text={was.text} size={was.size} lines={was.lines} />
          </Animated.View>
        ) : null}
      </GoldButton>
      {note ? <View style={[styles.note, { height: to.h * NOTE_H, bottom: to.h * NOTE_UP }]}>{note}</View> : null}
    </Animated.View>
  );
}

function Inside({ mode, flight }: { mode: HomeMode; flight: Flight | null }) {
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

/** What every room is: the inside of its card, the way back, the title, the one button. The rest is the room's own. */
export function RoomStage({
  mode,
  layout,
  title,
  titleWas = title,
  under,
  backLabel,
  flight = null,
  was = null,
  action,
  onBack,
  children,
}: {
  mode: HomeMode;
  layout: StageLayout;
  title: string;
  /** What home calls it, where that is something else. */
  titleWas?: string;
  /** A quieter line under the title. */
  under?: string;
  backLabel?: string;
  flight?: Flight | null;
  was?: ActionWas | null;
  action: StageAction | null;
  onBack: () => void;
  children?: ReactNode;
}) {
  const { t } = useTranslation();
  const { k, back } = layout;
  const clear = useClearOfBanner(back.y);
  const { height } = useOrientedWindow();
  const tall = useTextRoom();
  return (
    <RoomModeProvider mode={mode}>
      <FlightProvider value={flight}>
        <LeavingProvider mode={mode} stands={!flight && tall === 1}>
        <View style={styles.wholeRoom}>
          <Inside mode={mode} flight={flight} />
          <Animated.View testID="room-things" pointerEvents="box-none" style={[StyleSheet.absoluteFill, clear]}>
          <TallRoom by={tall} height={height * tall}>
          <Arriving beat="back" x={back.x} y={back.y} door style={{ width: back.w, height: back.h }}>
            <SlabKey k={k} label={backLabel ?? t("common.back")} onPress={onBack} style={styles.fill}>
              <Ionicons name="chevron-back-outline" size={IconSize.l} color={Enamel.slab.ink} {...a11yHidden()} />
            </SlabKey>
          </Arriving>
          {children}
          <Title text={title} was={titleWas} under={under} flight={flight} room={layout} />
          {action && <Action action={action} was={was} flight={flight} room={layout} />}
          </TallRoom>
          </Animated.View>
        </View>
        </LeavingProvider>
      </FlightProvider>
    </RoomModeProvider>
  );
}

const styles = StyleSheet.create({
  wholeRoom: { ...StyleSheet.absoluteFill, overflow: "hidden", pointerEvents: "box-none" },
  fill: { flex: 1 },
  titleBox: { position: "absolute", transformOrigin: "0% 0%" },
  title: { fontFamily: Font.display, color: Menu.words },
  under: { fontFamily: Font.textStrong, color: Menu.line },
  action: { position: "absolute", left: 0, top: 0 },
  note: { position: "absolute", left: 0, right: 0, alignItems: "center", justifyContent: "center", pointerEvents: "none" },
  middle: { alignItems: "center", justifyContent: "center" },
});
