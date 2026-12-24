import React from "react";
import { StyleSheet, View } from "react-native";
import Animated, { useAnimatedStyle, type SharedValue } from "react-native-reanimated";
import { Room } from "@/components/HomeBackdrop";
import { useRoomMode } from "@/components/roomMode";
import { a11yHidden } from "@/lib/a11y";
import { Menu, withAlpha } from "@/lib/theme";

/** The room a screen stands in: home's own picture, quieter under words. */
export function RoomBackdrop({ walk }: { /** The way in, from 0 to 1. */ walk?: SharedValue<number> }) {
  const mode = useRoomMode();
  const nearer = useAnimatedStyle(() => ({ transform: [{ scale: 1 + (walk ? walk.get() : 1) * NEARER }] }));
  const quieter = useAnimatedStyle(() => ({ opacity: walk ? walk.get() : 1 }));
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none" {...a11yHidden()}>
      <Animated.View style={[StyleSheet.absoluteFill, nearer]}>
        <Room key={mode} mode={mode} first />
      </Animated.View>
      <Animated.View style={[StyleSheet.absoluteFill, styles.quiet, quieter]} />
    </View>
  );
}

/** How far into the room the camera goes for a screen: a few steps, where a game's room is a whole way. */
const NEARER = 0.08;

const styles = StyleSheet.create({
  quiet: { backgroundColor: withAlpha(Menu.shade, Menu.quiet) },
});
