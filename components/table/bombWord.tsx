import { StyleSheet, View } from "react-native";
import Animated, { Easing, useAnimatedStyle, withTiming, type SharedValue } from "react-native-reanimated";
import { bombWordPose, isBombTier } from "@/components/impact";
import type { TableLayout } from "@/components/tableLayout";
import { a11yHidden } from "@/lib/a11y";
import { usePrefersReducedMotion } from "@/lib/accessibility";
import { useTranslation, type Locale } from "@/lib/i18n";
import { useOwnedValue } from "@/lib/motion";
import { Layer, Motion } from "@/lib/theme";
import type { LandingSignal } from "./useFlightClock";
import { useLandingReaction } from "./useLandingReaction";

const WORD_FOR = Motion.landing.word.end;

/** `term.combo.bomb` moulded in each language, and its width in shares of its height. */
const WORD: Record<Locale, { art: () => number; aspect: number }> = {
  it: { art: () => require("../../assets/images/table/bomb_it.webp") as number, aspect: 300 / 117 },
  en: { art: () => require("../../assets/images/table/bomb_en.webp") as number, aspect: 244 / 117 },
  sq: { art: () => require("../../assets/images/table/bomb_sq.webp") as number, aspect: 384 / 117 },
};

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
  const { art, aspect } = WORD[locale];
  const w = at.h * aspect;
  return (
    <View pointerEvents="none" style={[styles.at, { left: at.centreX - w / 2, top: at.y }]} {...a11yHidden()}>
      <Animated.Image testID="bomb-word" source={art()} resizeMode="stretch" style={[{ width: w, height: at.h }, style]} />
    </View>
  );
}

const styles = StyleSheet.create({ at: { position: "absolute", zIndex: Layer.moment } });
