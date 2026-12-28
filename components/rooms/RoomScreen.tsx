import React, { type ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import Animated, { FadeIn, ReduceMotion } from "react-native-reanimated";
import { useWarmCardArt } from "@/components/CardView";
import type { HomeMode } from "@/components/homeMenuModel";
import { Room } from "@/components/parts/Room";
import { usePrefersReducedMotion } from "@/lib/accessibility";
import { clipOverflow } from "@/lib/platform";
import { Menu, motionMs } from "@/lib/theme";

/** A room as a screen of its own: under reduced motion, or where it `fades`, what stands in it fades in where the camera would have flown. */
export function RoomScreen({ mode, fades = false, children }: { mode: HomeMode; /** Come to from a screen no camera flies from. */ fades?: boolean; children: ReactNode }) {
  const reduceMotion = usePrefersReducedMotion();
  const fadesIn = fades || reduceMotion;
  useWarmCardArt();
  return (
    <View role="main" style={[styles.screen, clipOverflow]}>
      {fadesIn && <Room mode={mode} />}
      <Animated.View style={styles.things} entering={fadesIn ? FadeIn.duration(motionMs("reveal", reduceMotion)).reduceMotion(ReduceMotion.Never) : undefined}>
        {children}
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: Menu.night, overflow: "hidden" },
  things: { flex: 1 },
});
