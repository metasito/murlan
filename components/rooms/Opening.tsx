import React from "react";
import { StyleSheet } from "react-native";
import Animated, { useAnimatedStyle } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { homeLayout } from "@/components/homeCardField";
import type { HomeMode } from "@/components/homeMenuModel";
import { beatAt, type Flight } from "@/components/parts/camera";
import { Room } from "@/components/parts/Room";
import { useOrientedWindow } from "@/lib/device/orientation";
import { mix } from "@/lib/timeline/easing";

/** How deep the inside stands before the camera is there. */
const DEEP = 0.16;
/** It opens this far past the window, whose corners are then clear of its round ones. */
const PAST = 1.12;
const CORNER = 34;
/** It opens upright, as the card is, and widens into the window's shape. */
const UPRIGHT = 0.7;

/** The inside of the front card, opening in the card itself until it is all there is: nothing of it is ever seen through anything. */
export function Opening({ mode, flight }: { mode: HomeMode; flight: Flight }) {
  const { width, height } = useOrientedWindow();
  const { x, y } = homeLayout({ width, height }, useSafeAreaInsets()).cards.places[0];
  const size = (e: number) => {
    "worklet";
    const upright = Math.min(width, height * UPRIGHT) / width;
    return { by: Math.max(1e-3, e * PAST * mix(upright, 1, e)), down: Math.max(1e-3, e * PAST) };
  };
  const place = (e: number) => {
    "worklet";
    return { x: (x - width / 2) * (1 - e), y: (y - height / 2) * (1 - e) };
  };
  const opens = useAnimatedStyle(() => {
    const e = beatAt("room", flight.clock.get(), flight.heading.get());
    const [{ by, down }, at] = [size(e), place(e)];
    return { opacity: e > 0.001 ? 1 : 0, transform: [{ translateX: at.x }, { translateY: at.y }, { scaleX: by }, { scaleY: down }] };
  });
  const still = useAnimatedStyle(() => {
    const e = beatAt("room", flight.clock.get(), flight.heading.get());
    const [{ by, down }, at] = [size(e), place(e)];
    const deep = 1 - (1 - e) * DEEP;
    return { transform: [{ scaleX: deep / by }, { scaleY: deep / down }, { translateX: -at.x / deep }, { translateY: -at.y / deep }] };
  });
  return (
    <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.opening, opens]}>
      <Animated.View style={[StyleSheet.absoluteFill, still]}>
        <Room mode={mode} />
      </Animated.View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({ opening: { overflow: "hidden", borderRadius: CORNER } });
