import { StyleSheet, View } from "react-native";
import Animated, { Easing, useAnimatedStyle, withTiming, type SharedValue } from "react-native-reanimated";
import { bombWordPose, isBombTier } from "@/components/impact";
import type { TableLayout } from "@/components/tableLayout";
import { a11yHidden } from "@/lib/a11y";
import { usePrefersReducedMotion } from "@/lib/accessibility";
import { useTranslation } from "@/lib/i18n";
import { useOwnedValue } from "@/lib/motion";
import { Layer, Motion } from "@/lib/theme";
import { BOMB_ART } from "./tableArt";
import type { LandingSignal } from "./useFlightClock";
import { useLandingReaction } from "./useLandingReaction";

const WORD_FOR = Motion.landing.word.end;

/** The bomb's name, stamped between the pile and the hand as it lands. */
export function BombWord({ at, landing }: { at: TableLayout["bombWord"]; landing: SharedValue<LandingSignal> }) {
  const { locale } = useTranslation();
  const reduceMotion = usePrefersReducedMotion();
  const elapsed = useOwnedValue<number>(WORD_FOR);
  useLandingReaction(landing, (l) => {
    "worklet";
    if (!isBombTier(l.tier) || l.catchUp) return;
    elapsed.set(0);
    elapsed.set(withTiming(WORD_FOR, { duration: WORD_FOR, easing: Easing.linear }));
  });
  const style = useAnimatedStyle(() => {
    const { opacity, scale } = bombWordPose(elapsed.value, reduceMotion);
    return { opacity, transform: [{ scale }] };
  });
  const { art, aspect } = BOMB_ART[locale];
  const w = at.h * aspect;
  return (
    <View pointerEvents="none" style={[styles.at, { left: at.centreX - w / 2, top: at.y }]} {...a11yHidden()}>
      <Animated.Image testID="bomb-word" source={art()} resizeMode="stretch" style={[{ width: w, height: at.h }, style]} />
    </View>
  );
}

const styles = StyleSheet.create({ at: { position: "absolute", zIndex: Layer.moment } });
