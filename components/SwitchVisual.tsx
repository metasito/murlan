// What an on/off switch looks like, with no control of its own.
//
// Two things render it: `components/Toggle.tsx`, which wraps it in its own
// Pressable, and `SwitchRow` (components/SettingsRows.tsx), where the whole row
// is the control and the switch is the part of it that moves. Neither may expose
// an accessible node here — the control that owns it is already named.
import React, { useEffect } from "react";
import { StyleSheet, View } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import Animated, { useAnimatedStyle, withSpring } from "react-native-reanimated";
import { Sunk } from "@/components/parts/Track";
import { Slab } from "@/components/parts/Slab";
import { a11yHidden } from "@/lib/a11y";
import { usePrefersReducedMotion } from "@/lib/accessibility";
import { useOwnedValue } from "@/lib/motion";
import { Enamel, enamelEdge, IconSize, Motion } from "@/lib/theme";
import { clamp01 } from "@/lib/timeline/easing";

/** At `scale` 1. */
const TRACK = { w: 54, h: 32, corner: 12 };
const KEY = { w: 26, h: 22, corner: 8, side: 2.5 };
const PAD = 4;

/** A choice of two, as every other choice is: a sunk black track with an ivory key in it, gold under the key once it is on, and a cross or a check on the key. */
export function SwitchVisual({ on, scale = 1 }: { on: boolean; scale?: number }) {
  const reduceMotion = usePrefersReducedMotion();
  const at = useOwnedValue(on ? 1 : 0);
  useEffect(() => {
    if (at.get() === Number(on)) return;
    at.set(reduceMotion ? Number(on) : withSpring(Number(on), Motion.spring.key));
  }, [at, on, reduceMotion]);
  const travel = (TRACK.w - KEY.w - 2 * PAD) * scale;
  const slides = useAnimatedStyle(() => ({ transform: [{ translateX: at.get() * travel }] }));
  const lit = useAnimatedStyle(() => ({ opacity: clamp01(at.get()) }));
  const crossed = useAnimatedStyle(() => ({ opacity: 1 - clamp01(at.get()) }));
  const track = { width: TRACK.w * scale, height: TRACK.h * scale };
  return (
    <View {...a11yHidden()} style={track}>
      <Sunk corner={TRACK.corner * scale} />
      <Animated.View style={[StyleSheet.absoluteFill, styles.lit, { borderRadius: TRACK.corner * scale }, lit]} />
      <Animated.View style={[styles.key, { left: PAD * scale, top: PAD * scale }, slides]}>
        <Slab of="ivory" k={scale} corner={KEY.corner} style={{ width: KEY.w * scale, height: KEY.h * scale, ...enamelEdge("ivory", scale, { side: KEY.side }) }}>
          <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.glyph, crossed]}>
            <Ionicons name="close-outline" size={IconSize.m * scale} color={Enamel.ivory.ink} {...a11yHidden()} />
          </Animated.View>
          <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.glyph, lit]}>
            <Ionicons name="checkmark-outline" size={IconSize.m * scale} color={Enamel.ivory.ink} {...a11yHidden()} />
          </Animated.View>
        </Slab>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  lit: { backgroundColor: Enamel.gold.face },
  key: { position: "absolute" },
  glyph: { alignItems: "center", justifyContent: "center" },
});
