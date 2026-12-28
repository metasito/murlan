import React, { type ReactNode } from "react";
import { StyleSheet } from "react-native";
import Animated, { FadeIn } from "react-native-reanimated";
import { useWarmCardArt } from "@/components/CardView";
import { usePrefersReducedMotion } from "@/lib/accessibility";
import { Menu, Motion } from "@/lib/theme";

/** A room as a screen of its own: there at once, as the camera left it, unless it `fades` in. */
export function RoomScreen({ fades = false, children }: { /** Come to from a screen no camera flies from. */ fades?: boolean; children: ReactNode }) {
  const reduceMotion = usePrefersReducedMotion();
  useWarmCardArt();
  return (
    <Animated.View role="main" style={styles.screen} entering={fades && !reduceMotion ? FadeIn.duration(Motion.duration.reveal) : undefined}>
      {children}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: Menu.night, overflow: "hidden" },
});
