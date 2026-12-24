import React, { useState } from "react";
import { StyleSheet, View, type ImageSourcePropType } from "react-native";
import Animated, { ReduceMotion, useAnimatedStyle, useSharedValue, withTiming } from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import type { HomeMode } from "@/components/homeMenuModel";
import { a11yHidden } from "@/lib/a11y";
import { usePrefersReducedMotion } from "@/lib/accessibility";
import { motionMs } from "@/lib/theme";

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
      {layers.map((layer) => (
        <Room
          key={layer.id}
          mode={layer.mode}
          onShown={() => setLayers((now) => now.filter((other) => other.id >= layer.id))}
        />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  room: { ...StyleSheet.absoluteFill, width: "100%", height: "100%" },
});
