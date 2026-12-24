import { StyleSheet, View } from "react-native";
import Animated, { useAnimatedStyle, type SharedValue } from "react-native-reanimated";
import { bombWordPose, isBombTier } from "@/components/impact";
import { BOMB_WORD_H, type TableLayout } from "@/components/tableLayout";
import { a11yHidden } from "@/lib/a11y";
import { usePrefersReducedMotion } from "@/lib/accessibility";
import { useTranslation } from "@/lib/i18n";
import { usePicture } from "@/lib/pictures";
import { Layer, Motion } from "@/lib/theme";
import { ClothWord } from "./clothWord";
import { BOMB_ART } from "./tableArt";
import type { LandingSignal } from "./useFlightClock";
import { useLandingClock } from "./useLandingReaction";

const WORD_FOR = Motion.landing.word.end;

/** The bomb's name, stamped between the pile and the hand as it lands. */
export function BombWord({ at, landing }: { at: TableLayout["bombWord"]; landing: SharedValue<LandingSignal> }) {
  const { t, locale } = useTranslation();
  const reduceMotion = usePrefersReducedMotion();
  const { elapsed } = useLandingClock(landing, WORD_FOR, (l) => {
    "worklet";
    return isBombTier(l.tier) && !l.catchUp;
  });
  const style = useAnimatedStyle(() => {
    const { opacity, scale } = bombWordPose(elapsed.value, reduceMotion);
    return { opacity, transform: [{ scale }] };
  });
  const { art, aspect } = BOMB_ART[locale];
  const w = at.h * aspect;
  const { asked, missing, onError, onLoad } = usePicture(art());
  return (
    <View pointerEvents="none" style={[styles.at, { left: at.centreX - w / 2, top: at.y }]} {...a11yHidden()}>
      {missing && (
        <Animated.View testID="bomb-word-plain" style={[StyleSheet.absoluteFill, styles.plain, style]}>
          <ClothWord mine numberOfLines={1} scale={at.h / BOMB_WORD_H} height={at.h}>
            {t("term.combo.bomb")}
          </ClothWord>
        </Animated.View>
      )}
      <Animated.Image key={asked} onError={onError} onLoad={onLoad} testID="bomb-word" source={art()} resizeMode="stretch" style={[{ width: w, height: at.h }, style]} />
    </View>
  );
}

const styles = StyleSheet.create({ at: { position: "absolute", zIndex: Layer.moment }, plain: { alignItems: "center" } });
