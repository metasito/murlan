import React, { useEffect, useRef, useState } from "react";
import { StyleSheet, View } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import Animated, { ReduceMotion, useAnimatedStyle, withTiming } from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import type { HomeMode } from "@/components/homeMenuModel";
import { beatAt, type Flight } from "@/components/parts/camera";
import { a11yHidden } from "@/lib/a11y";
import { usePrefersReducedMotion } from "@/lib/accessibility";
import { useOwnedValue } from "@/lib/motion";
import { fetchPictures, usePicture } from "@/lib/pictures";
import { Menu, motionMs, withAlpha } from "@/lib/theme";

const ROOMS: Record<HomeMode, () => number> = {
  online: () => require("../assets/images/home/room_online.webp") as number,
  friends: () => require("../assets/images/home/room_friends.webp") as number,
  offline: () => require("../assets/images/home/room_bots.webp") as number,
  passAndPlay: () => require("../assets/images/home/room_passAndPlay.webp") as number,
};

/** Fetches every room, so one chosen with no connection has its picture. */
export function warmRooms(): void {
  fetchPictures(Object.values(ROOMS).map((room) => room()));
}

/** The rooms already drawn once: a screen opened in one of them shows its picture at once, so the room seems never to have left. */
const seen = new Set<HomeMode>();

/** Whether the player comes from a room of this app, and not from a link: only then is there a way in to be shown. */
export const comesFromARoom = (): boolean => seen.size > 0;

interface RoomLayer {
  id: number;
  mode: HomeMode;
}

const fadeIn = (reduceMotion: boolean, done?: (finished?: boolean) => void) =>
  withTiming(1, { duration: motionMs("reveal", reduceMotion), reduceMotion: ReduceMotion.Never }, done);

/** Its own plain colour, which needs nothing from the network, and its picture over that once it is in. */
export function Room({ mode, first, onShown }: { mode: HomeMode; first: boolean; onShown?: () => void }) {
  const reduceMotion = usePrefersReducedMotion();
  const ground = useOwnedValue(first ? 1 : 0);
  const picture = useOwnedValue(seen.has(mode) ? 1 : 0);
  const covers = useAnimatedStyle(() => ({ opacity: ground.get() }));
  const pictured = useAnimatedStyle(() => ({ opacity: picture.get() }));
  const { asked, onError, onLoad } = usePicture(ROOMS[mode]());
  const shown = useRef(onShown);
  useEffect(() => {
    if (first) return;
    const done = () => shown.current?.();
    ground.set(
      fadeIn(reduceMotion, (finished) => {
        "worklet";
        if (finished) scheduleOnRN(done);
      })
    );
  }, [first, ground, reduceMotion]);
  return (
    <Animated.View style={[StyleSheet.absoluteFill, covers]}>
      <LinearGradient colors={Menu.room[mode]} start={LEFT} end={CORNER} style={StyleSheet.absoluteFill} />
      <Animated.Image
        key={asked}
        testID={`home-room-${mode}`}
        source={ROOMS[mode]()}
        resizeMode="cover"
        style={[styles.room, pictured]}
        onError={onError}
        onLoad={() => {
          onLoad?.();
          if (!seen.has(mode)) picture.set(fadeIn(reduceMotion));
          seen.add(mode);
        }}
      />
    </Animated.View>
  );
}

/** The room behind the home menu. The one on show stays until the new one has covered it. */
export function HomeBackdrop({ mode, flight }: { mode: HomeMode; flight?: Flight }) {
  const nearer = useAnimatedStyle(() => ({ transform: [{ scale: flight ? 1 + beatAt("dolly", flight.clock.get(), flight.heading.get()) * NEARER : 1 }] }));
  const [layers, setLayers] = useState<RoomLayer[]>([{ id: 0, mode }]);
  const top = layers[layers.length - 1];
  if (top.mode !== mode) setLayers([...layers, { id: top.id + 1, mode }]);

  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none" {...a11yHidden()}>
      <Animated.View style={[StyleSheet.absoluteFill, nearer]}>
      {layers.map((layer) => (
        <Room
          key={layer.id}
          mode={layer.mode}
          first={layer.id === 0}
          onShown={() => setLayers((now) => now.filter((other) => other.id >= layer.id))}
        />
      ))}
      </Animated.View>
      <LinearGradient colors={SIDE_SHADE} locations={SIDE_STOPS} start={LEFT} end={RIGHT} style={StyleSheet.absoluteFill} />
      <LinearGradient colors={FOOT_SHADE} locations={FOOT_STOPS} style={StyleSheet.absoluteFill} />
    </View>
  );
}

/** How much larger the room behind the cards grows as the camera passes through it. */
const NEARER = 0.46;
const LEFT = { x: 0, y: 0 };
const RIGHT = { x: 1, y: 0 };
const CORNER = { x: 1, y: 1 };
/** The words keep a quiet, darker side of the room, and the links a darker foot, whatever its colour. */
const SIDE_SHADE = [withAlpha(Menu.shade, 0.34), withAlpha(Menu.shade, 0.2), withAlpha(Menu.shade, 0)] as const;
const SIDE_STOPS = [0, 0.3, 0.55] as const;
const FOOT_SHADE = [withAlpha(Menu.shade, 0), withAlpha(Menu.shade, 0.42)] as const;
const FOOT_STOPS = [0.74, 1] as const;

const styles = StyleSheet.create({
  room: { position: "absolute", left: "-4%", top: "-4%", width: "108%", height: "108%" },
});
