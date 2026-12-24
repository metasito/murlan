import React, { useState } from "react";
import { StyleSheet, View, type ImageSourcePropType } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import Animated, { ReduceMotion, useAnimatedStyle, useSharedValue, withTiming } from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import type { HomeMode } from "@/components/homeMenuModel";
import { a11yHidden } from "@/lib/a11y";
import { usePrefersReducedMotion } from "@/lib/accessibility";
import { Menu, motionMs, withAlpha } from "@/lib/theme";

const ROOMS: Record<HomeMode, () => ImageSourcePropType> = {
  online: () => require("../assets/images/home/room_online.webp") as number,
  friends: () => require("../assets/images/home/room_friends.webp") as number,
  offline: () => require("../assets/images/home/room_bots.webp") as number,
  passAndPlay: () => require("../assets/images/home/room_passAndPlay.webp") as number,
};

interface RoomLayer {
  id: number;
  mode: HomeMode;
}

function Room({ mode, onShown }: { mode: HomeMode; onShown: () => void }) {
  const reduceMotion = usePrefersReducedMotion();
  const opacity = useSharedValue(0);
  const style = useAnimatedStyle(() => ({ opacity: opacity.get() }));
  return (
    <Animated.Image
      testID={`home-room-${mode}`}
      source={ROOMS[mode]()}
      resizeMode="cover"
      style={[styles.room, style]}
      onLoad={() =>
        opacity.set(
          withTiming(1, { duration: motionMs("reveal", reduceMotion), reduceMotion: ReduceMotion.Never }, (finished) => {
            if (finished) scheduleOnRN(onShown);
          })
        )
      }
    />
  );
}

/**
 * The room behind the home menu. A mode's picture is fetched when that mode is first chosen, and the
 * one on show stays until the new one has loaded and covered it.
 */
export function HomeBackdrop({ mode }: { mode: HomeMode }) {
  const [layers, setLayers] = useState<RoomLayer[]>([{ id: 0, mode }]);
  const top = layers[layers.length - 1];
  if (top.mode !== mode) setLayers([...layers, { id: top.id + 1, mode }]);

  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none" {...a11yHidden()}>
      <LinearGradient colors={GROUND} style={StyleSheet.absoluteFill} />
      {layers.map((layer) => (
        <Room
          key={layer.id}
          mode={layer.mode}
          onShown={() => setLayers((now) => now.filter((other) => other.id >= layer.id))}
        />
      ))}
      <LinearGradient colors={SIDE_SHADE} locations={SIDE_STOPS} start={LEFT} end={RIGHT} style={StyleSheet.absoluteFill} />
      <LinearGradient colors={FOOT_SHADE} locations={FOOT_STOPS} style={StyleSheet.absoluteFill} />
    </View>
  );
}

/** What public/index.html paints before the app has loaded. */
const GROUND = [Menu.nightLit, Menu.night] as const;
const LEFT = { x: 0, y: 0 };
const RIGHT = { x: 1, y: 0 };
/** The words keep a quiet, darker side of the room, and the links a darker foot, whatever its colour. */
const SIDE_SHADE = [withAlpha(Menu.shade, 0.34), withAlpha(Menu.shade, 0.2), withAlpha(Menu.shade, 0)] as const;
const SIDE_STOPS = [0, 0.3, 0.55] as const;
const FOOT_SHADE = [withAlpha(Menu.shade, 0), withAlpha(Menu.shade, 0.42)] as const;
const FOOT_STOPS = [0.74, 1] as const;

const styles = StyleSheet.create({
  room: { position: "absolute", left: "-4%", top: "-4%", width: "108%", height: "108%" },
});
