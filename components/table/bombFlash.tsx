import { StyleSheet, type ViewStyle } from "react-native";
import Animated, { Easing, ReduceMotion, useAnimatedStyle, useSharedValue, withTiming, type SharedValue } from "react-native-reanimated";
import { isBombTier } from "@/components/impact";
import { usePrefersReducedMotion } from "@/lib/accessibility";
import type { Point } from "@/components/tableLayout";
import { useOwnedValue } from "@/lib/motion";
import { BombFx, Layer, withAlpha } from "@/lib/theme";
import type { LandingSignal } from "./useFlightClock";
import { useLandingReaction } from "./useLandingReaction";

/** A bomb's flash at contact, out over the cloth from under the pile `at`, never two within `BombFx.flashGapMs`: a photosensitivity cap. */
export function BombFlash({ at, tint, landing }: { at: Point; tint: string; landing: SharedValue<LandingSignal> }) {
  const reduceMotion = usePrefersReducedMotion();
  const opacity = useOwnedValue(0);
  const lastAt = useSharedValue(-Infinity);
  useLandingReaction(landing, (l) => {
    "worklet";
    if (reduceMotion || l.catchUp || !isBombTier(l.tier) || l.at - lastAt.value < BombFx.flashGapMs) return;
    lastAt.value = l.at;
    opacity.set(1);
    opacity.set(withTiming(0, { duration: BombFx.flashMs, easing: Easing.out(Easing.cubic), reduceMotion: ReduceMotion.Never }));
  });
  const style = useAnimatedStyle(() => ({ opacity: opacity.value }));
  return <Animated.View testID="bomb-flash" pointerEvents="none" style={[StyleSheet.absoluteFill, styles.flash, { backgroundImage: `radial-gradient(circle at ${at.x}px ${at.y}px, ${withAlpha(tint, core)} 0%, ${withAlpha(tint, bloom)} ${100 * bloomAt}%, ${withAlpha(tint, 0)} ${100 * reach}%)` } as ViewStyle, style]} />;
}

const { core, bloom, bloomAt, reach } = BombFx.flash;

const styles = StyleSheet.create({ flash: { zIndex: Layer.particles } });
