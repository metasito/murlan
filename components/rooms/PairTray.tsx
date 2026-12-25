import React from "react";
import { StyleSheet, View } from "react-native";
import Animated, { FadeIn, FadeOut } from "react-native-reanimated";
import type { Box } from "@/components/homeCardField";
import { absoluteBox } from "@/components/boxStyle";
import { TrackLabel } from "@/components/parts/Track";
import { a11yHidden } from "@/lib/a11y";
import { usePrefersReducedMotion } from "@/lib/accessibility";
import { EnamelEdge, Motion, SunkRoom } from "@/lib/theme";

const CORNER = 14;
const NAME_IN = 10;

/** The one hollow two partners stand in; your own is edged in ivory. `name` stands on its upper edge. */
export function PairTray({ box, own, name, nameY = 0, k }: { box: Box; own: boolean; name?: string; /** From the box's upper edge. */ nameY?: number; k: number }) {
  const reduceMotion = usePrefersReducedMotion();
  return (
    <Animated.View
      pointerEvents="none"
      entering={reduceMotion ? undefined : FadeIn.duration(Motion.duration.shift)}
      exiting={reduceMotion ? undefined : FadeOut.duration(Motion.duration.tap)}
      style={absoluteBox(box)}
    >
      <View style={[StyleSheet.absoluteFill, styles.tray, { borderRadius: CORNER * k, boxShadow: EnamelEdge.tray(own) }]} {...a11yHidden()} />
      {name ? <TrackLabel k={k} style={{ position: "absolute", left: NAME_IN * k, top: nameY }}>{name}</TrackLabel> : null}
    </Animated.View>
  );
}

const styles = StyleSheet.create({ tray: { backgroundColor: SunkRoom.tray } });
