import React, { type ReactNode } from "react";
import { StyleSheet } from "react-native";
import Animated, { FadeIn, ReduceMotion } from "react-native-reanimated";
import { usePrefersReducedMotion } from "@/lib/accessibility";
import { Menu, motionMs } from "@/lib/theme";

/** A room as a screen of its own: under reduced motion it fades in where the camera would have flown. */
export function RoomScreen({ children }: { children: ReactNode }) {
  const reduceMotion = usePrefersReducedMotion();
  return (
    <Animated.View role="main" style={styles.screen} entering={reduceMotion ? FadeIn.duration(motionMs("reveal", reduceMotion)).reduceMotion(ReduceMotion.Never) : undefined}>
      {children}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: Menu.night, overflow: "hidden" },
});
