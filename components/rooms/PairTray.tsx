import React from "react";
import { StyleSheet, View } from "react-native";
import Animated, { FadeIn, FadeOut } from "react-native-reanimated";
import type { Box } from "@/components/homeCardField";
import { absoluteBox } from "@/components/boxStyle";
import { a11yHidden } from "@/lib/a11y";
import { usePrefersReducedMotion } from "@/lib/accessibility";
import { EnamelEdge, Motion, SunkRoom } from "@/lib/theme";

const CORNER = 14;

/** The one hollow two partners stand in; your own is edged in ivory. */
export function PairTray({ box, own, k }: { box: Box; own: boolean; k: number }) {
  const reduceMotion = usePrefersReducedMotion();
  return (
    <Animated.View
      testID="room-pair"
      pointerEvents="none"
      entering={reduceMotion ? undefined : FadeIn.duration(Motion.duration.shift)}
      exiting={reduceMotion ? undefined : FadeOut.duration(Motion.duration.tap)}
      style={absoluteBox(box)}
    >
      <View style={[StyleSheet.absoluteFill, styles.tray, { borderRadius: CORNER * k, boxShadow: EnamelEdge.tray(own) }]} {...a11yHidden()} />
    </Animated.View>
  );
}

const styles = StyleSheet.create({ tray: { backgroundColor: SunkRoom.tray } });
