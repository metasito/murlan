import { useState } from "react";
import { StyleSheet, View } from "react-native";
import Animated, { useAnimatedStyle, type SharedValue } from "react-native-reanimated";
import { playWordPose, isGrandTier } from "@/components/impact";
import { PLAY_WORD, type WordPlace } from "@/components/tableLayout";
import { a11yHidden } from "@/lib/a11y";
import { usePrefersReducedMotion } from "@/lib/accessibility";
import { COMBO_NAME_KEYS } from "@/lib/comboName";
import type { CombinationType } from "@/lib/game/gameEngine";
import { useTranslation } from "@/lib/i18n";
import { usePicture } from "@/lib/pictures";
import { Layer, Motion } from "@/lib/theme";
import { ClothWord } from "./clothWord";
import { BOMB_ART, ROYAL_ART } from "./tableArt";
import type { LandingSignal } from "./useFlightClock";
import { useLandingClock } from "./useLandingReaction";

const WORD_FOR = Motion.landing.word.end;
/** What a word set in letters is drawn at, a share of its picture's height. */
const PLAIN = 0.6;

type Named = "bomb" | "royal_straight";
const ART = { bomb: BOMB_ART, royal_straight: ROYAL_ART };

/** The word a play is stamped with, or null for one that has none. */
export const playWordOf = (type: CombinationType | undefined): Named | null => (type === "bomb" || type === "royal_straight" ? type : null);

/** A bomb's or a royal straight's name, stamped over the foot of its cards as they land. The word outlasts its `play`, whose answer may land under it. */
export function PlayWord({ play, at, landing }: { play: Named | null; at: WordPlace; landing: SharedValue<LandingSignal> }) {
  const { t, locale } = useTranslation();
  const reduceMotion = usePrefersReducedMotion();
  const { elapsed } = useLandingClock(landing, WORD_FOR, (l) => {
    "worklet";
    return isGrandTier(l.tier) && !l.catchUp;
  });
  const style = useAnimatedStyle(() => {
    const { opacity, scale } = playWordPose(elapsed.value, reduceMotion);
    return { opacity, transform: [{ scale }] };
  });
  const [word, setWord] = useState(play ?? "bomb");
  if (play !== null && play !== word) setWord(play);
  const { art, aspect } = ART[word][locale];
  const w = Math.min(at.h * aspect, (at.h * PLAY_WORD.w) / PLAY_WORD.h);
  const h = w / aspect;
  const { asked, missing, onError, onLoad } = usePicture(art());
  return (
    <View pointerEvents="none" style={[styles.at, { left: at.centreX - w / 2, top: at.y + at.h - h }]} {...a11yHidden()}>
      {missing && (
        <Animated.View testID="bomb-word-plain" style={[StyleSheet.absoluteFill, styles.plain, style]}>
          <ClothWord mine numberOfLines={1} scale={(PLAIN * at.h) / PLAY_WORD.h} height={h}>
            {t(COMBO_NAME_KEYS[word])}
          </ClothWord>
        </Animated.View>
      )}
      <Animated.Image key={`${word}${asked}`} onError={onError} onLoad={onLoad} testID={word === "bomb" ? "bomb-word" : "royal-word"} source={art()} resizeMode="stretch" style={[{ width: w, height: h }, style]} />
    </View>
  );
}

const styles = StyleSheet.create({ at: { position: "absolute", zIndex: Layer.moment }, plain: { alignItems: "center" } });
