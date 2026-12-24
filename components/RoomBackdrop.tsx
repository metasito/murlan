import React from "react";
import { StyleSheet, View } from "react-native";
import Animated, { useAnimatedStyle, type SharedValue } from "react-native-reanimated";
import { Room as HomeRoom } from "@/components/HomeBackdrop";
import { Room } from "@/components/parts/Room";
import { useRoomMode } from "@/components/roomMode";
import { a11yHidden } from "@/lib/a11y";

/** The room a screen stands in: the stepped inside of its way to play's card, which comes up out of home's room on the way in. */
export function RoomBackdrop({ walk }: { /** The way in, from 0 to 1. */ walk?: SharedValue<number> }) {
  const mode = useRoomMode();
  const inside = useAnimatedStyle(() => {
    const here = walk ? walk.get() : 1;
    return { opacity: here, transform: [{ scale: 1 - (1 - here) * DEEP }] };
  });
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none" {...a11yHidden()}>
      {walk && <HomeRoom key={mode} mode={mode} first />}
      <Animated.View style={[StyleSheet.absoluteFill, inside]}>
        <Room mode={mode} />
      </Animated.View>
    </View>
  );
}

/** How deep the inside stands before the camera is there. */
const DEEP = 0.1;
