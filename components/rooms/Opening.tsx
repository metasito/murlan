import React from "react";
import { Platform, StyleSheet } from "react-native";
import Animated, { useAnimatedStyle } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { homeLayout } from "@/components/homeCardField";
import type { HomeMode } from "@/components/homeMenuModel";
import { beatAt, type Flight } from "@/components/parts/camera";
import { Room } from "@/components/parts/Room";
import { useOrientedWindow } from "@/lib/device/orientation";
import { clamp01, mix } from "@/lib/timeline/easing";

/** How deep the inside stands before the camera is there. */
const DEEP = 0.16;
/** It opens this far past the window, whose corners are then clear of its round ones. */
const PAST = 1.12;
const CORNER = 34;
/** It opens sideways, as tall as the card's picture, in shares of the window's height. */
const TALL = 0.8;
/** Below this much of its way it is a strip over the figure's face, and fades there: sooner as it closes, where it would be seen to leave a dark band in the card. */
const STRIP = { in: 0.2, out: 0.5 };
/** An app decodes a picture in the first frame that draws it, and this one is as large as the window: from here on it is drawn, as a hair nobody sees, before the camera moves. */
const LEAST = Platform.OS === "web" ? 0 : 0.02;

/** The inside of the front card, opening sideways in the card itself until it is all there is: past that strip nothing of it is ever seen through anything. */
export function Opening({ mode, flight }: { mode: HomeMode; flight: Flight }) {
  const { width, height } = useOrientedWindow();
  const { x, y } = homeLayout({ width, height }, useSafeAreaInsets()).cards.places[0];
  const size = (e: number) => {
    "worklet";
    return { by: Math.max(1e-3, e * PAST), down: mix(TALL, PAST, e) };
  };
  const place = (e: number) => {
    "worklet";
    return { x: (x - width / 2) * (1 - e), y: (y - height / 2) * (1 - e) };
  };
  const opens = useAnimatedStyle(() => {
    const e = beatAt("room", flight.clock.get(), flight.heading.get());
    const [{ by, down }, at] = [size(e), place(e)];
    return { opacity: Math.max(LEAST, clamp01(e / (flight.heading.get() > 0 ? STRIP.in : STRIP.out))), transform: [{ translateX: at.x }, { translateY: at.y }, { scaleX: by }, { scaleY: down }] };
  });
  const still = useAnimatedStyle(() => {
    const e = beatAt("room", flight.clock.get(), flight.heading.get());
    const [{ by, down }, at] = [size(e), place(e)];
    const deep = 1 - (1 - e) * DEEP;
    return { transform: [{ scaleX: deep / by }, { scaleY: deep / down }, { translateX: -at.x / deep }, { translateY: -at.y / deep }] };
  });
  return (
    <Animated.View testID="room-opens" pointerEvents="none" style={[StyleSheet.absoluteFill, styles.opening, opens]}>
      <Animated.View style={[StyleSheet.absoluteFill, still]}>
        <Room mode={mode} />
      </Animated.View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({ opening: { overflow: "hidden", borderRadius: CORNER } });
