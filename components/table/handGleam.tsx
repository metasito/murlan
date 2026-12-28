import { useEffect, useRef } from "react";
import { StyleSheet, View, type ViewStyle } from "react-native";
import Animated, { Easing, ReduceMotion, useAnimatedStyle, withDelay, withTiming } from "react-native-reanimated";
import { a11yHidden } from "@/lib/a11y";
import { usePrefersReducedMotion, useReduceFlashes } from "@/lib/accessibility";
import { useOwnedValue } from "@/lib/motion";
import { Layer, TableLook, withAlpha } from "@/lib/theme";

/** After the turn's own lamp has come up, once over the hand and gone; `wide`: a share of the hand's width; `light`: no more than leaves the ranks as black as they are. */
const GLEAM = { after: 160, ms: 460, wide: 0.2, lean: 16, light: 0.42 };
const band = { backgroundImage: `linear-gradient(90deg, ${withAlpha(TableLook.lamp, 0)} 0%, ${withAlpha(TableLook.lamp, GLEAM.light)} 50%, ${withAlpha(TableLook.lamp, 0)} 100%)` } as ViewStyle;

/** The lamp's light passing once over the viewer's cards as the turn comes to them. */
export function HandGleam({ on, w, h }: { on: boolean; w: number; h: number }) {
  const reduceMotion = usePrefersReducedMotion();
  const still = useReduceFlashes() || reduceMotion;
  const at = useOwnedValue(1);
  const was = useRef(on);
  useEffect(() => {
    const comes = on && !was.current;
    was.current = on;
    if (!on) at.set(1);
    if (!comes || still) return;
    at.set(0);
    at.set(withDelay(GLEAM.after, withTiming(1, { duration: GLEAM.ms, easing: Easing.inOut(Easing.quad), reduceMotion: ReduceMotion.Never }), ReduceMotion.Never));
  }, [on, still, at]);
  const wide = GLEAM.wide * w;
  const passes = useAnimatedStyle(() => ({
    opacity: at.value <= 0 || at.value >= 1 ? 0 : 1,
    transform: [{ translateX: -2 * wide + (w + 3 * wide) * at.value }, { rotate: `${GLEAM.lean}deg` }],
  }));
  return (
    <View testID="hand-gleam" pointerEvents="none" {...a11yHidden()} style={[styles.over, { height: h }]}>
      <Animated.View style={[styles.band, { width: wide, top: -h * 0.3, height: h * 1.6 }, band, passes]} />
    </View>
  );
}

const styles = StyleSheet.create({ over: { position: "absolute", left: 0, right: 0, bottom: 0, overflow: "hidden", zIndex: Layer.moment }, band: { position: "absolute", left: 0 } });
