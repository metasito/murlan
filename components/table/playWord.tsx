import { useEffect } from "react";
import { StyleSheet, View } from "react-native";
import Animated, { useAnimatedReaction, useAnimatedStyle, type SharedValue } from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { isBombTier, playWordPose } from "@/components/impact";
import { PLAY_WORD, type WordPlace } from "@/components/tableLayout";
import { a11yHidden } from "@/lib/a11y";
import { usePrefersReducedMotion } from "@/lib/accessibility";
import { COMBO_NAME_KEYS } from "@/lib/comboName";
import { diag } from "@/lib/diagnostics";
import type { CombinationType } from "@/lib/game/gameEngine";
import { useTranslation } from "@/lib/i18n";
import { fetchPictures, usePicture } from "@/lib/pictures";
import { runGrade, type PlayGrade } from "@/lib/playGrade";
import { Layer, Motion } from "@/lib/theme";
import { ClothWord } from "./clothWord";
import { useCloth } from "./cloth";
import { BOMB_ART, playPictures, ROYAL_ART, RUN_ART } from "./tableArt";
import type { LandingSignal } from "./useFlightClock";
import { useLandingClock, useLandingReaction } from "./useLandingReaction";
import { evenly } from "@/lib/evenly";

const WORD_FOR = Motion.landing.word.end;
/** What a word set in letters is drawn at, a share of its picture's height. */
const PLAIN = 0.6;
/** A run of seven to nine is named at this share of a longer one's size. */
const SHORT_RUN = 0.76;

type Named = "bomb" | "royal_straight";
const ART = { bomb: BOMB_ART, royal_straight: ROYAL_ART };
/** A play by name, or a run by its length. */
export type Stamped = Named | number;
/** Every word a table can need, each mounted as long as the table is: a picture mounted in the flight of its own play has to come before it lands. */
const WORDS: readonly Stamped[] = ["bomb", "royal_straight", ...Object.keys(RUN_ART.en).map(Number)];

/** What a play is stamped with, or null for one that has nothing. */
export const playWordOf = (type: CombinationType | undefined, grade: PlayGrade | null): Stamped | null =>
  type === "bomb" || type === "royal_straight" ? type : grade && grade.run >= 2 ? grade.cards : null;

/** What the play that landed is stamped with, as `playWordOf` has it. */
function landedWord({ tier, grade }: LandingSignal): Stamped | null {
  "worklet";
  return isBombTier(tier) ? "bomb" : tier === "royal_straight" ? tier : grade.run >= 2 ? grade.cards : null;
}

// TEMPORARY #2528: what became of each word's picture, for the film to be read beside.
const wordRow = (word: Stamped | null, what: string, locale?: string) => diag({ k: "word", t: performance.now(), word: String(word), what, locale, wall: Date.now() });

/** The milliseconds of the word a landing stamps. */
export function usePlayWordClock(landing: SharedValue<LandingSignal>) {
  return useLandingClock(landing, WORD_FOR, (l) => {
    "worklet";
    return landedWord(l) !== null && !l.catchUp;
  }).elapsed;
}
export function wordStands(elapsed: SharedValue<number>): boolean {
  "worklet";
  return elapsed.value < WORD_FOR;
}

/** A bomb's, a royal straight's or a run's name, stamped over the foot of its cards as they land. */
export function PlayWord({ at, landing }: { at: WordPlace; landing: SharedValue<LandingSignal> }) {
  const { locale } = useTranslation();
  const elapsed = usePlayWordClock(landing);
  const cloth = useCloth();
  useLandingReaction(landing, (l) => {
    "worklet";
    scheduleOnRN(wordRow, landedWord(l), `landed seq=${l.seq} tier=${l.tier} cards=${l.cards} catchUp=${l.catchUp}`);
  });
  useEffect(() => fetchPictures(playPictures(locale, cloth)), [locale, cloth]);
  return WORDS.map((word) => <Stamp key={word} word={word} at={at} landing={landing} elapsed={elapsed} />);
}

function Stamp({ word, at, landing, elapsed }: { word: Stamped; at: WordPlace; landing: SharedValue<LandingSignal>; elapsed: SharedValue<number> }) {
  const { t, locale } = useTranslation();
  const reduceMotion = usePrefersReducedMotion();
  const { art, aspect } = typeof word === "number" ? RUN_ART[locale][word]! : ART[word][locale];
  const share = typeof word === "number" && runGrade(word) === 2 ? SHORT_RUN : 1;
  const w = share * Math.min(at.h * aspect, (at.h * PLAY_WORD.w) / PLAY_WORD.h);
  const h = w / aspect;
  const style = useAnimatedStyle(() => {
    if (landedWord(landing.value) !== word) return { opacity: 0 };
    const { opacity, scale, turn } = playWordPose(elapsed.value, reduceMotion);
    return { opacity, transform: [{ rotate: `${turn}deg` }, ...evenly(scale)] };
  });
  const { asked, missing, onError, onLoad } = usePicture(art());
  useAnimatedReaction(
    () => landedWord(landing.value) === word && playWordPose(elapsed.value, reduceMotion).opacity > 0.5,
    (on, was) => {
      if (on !== (was ?? false)) scheduleOnRN(wordRow, word, on ? "opaque" : "clear");
    }
  );
  useEffect(() => {
    wordRow(word, "mount", locale);
    return () => wordRow(word, "unmount");
  }, [word, locale]);
  const name = typeof word === "number" ? `${t(COMBO_NAME_KEYS.straight)} ${word}` : t(COMBO_NAME_KEYS[word]);
  return (
    <View pointerEvents="none" style={[styles.at, { left: at.centreX - w / 2, top: at.y + at.h - h }]} {...a11yHidden()}>
      {missing && (
        <Animated.View testID="bomb-word-plain" style={[StyleSheet.absoluteFill, styles.plain, style]}>
          <ClothWord mine numberOfLines={1} scale={(PLAIN * share * at.h) / PLAY_WORD.h} height={h}>
            {name}
          </ClothWord>
        </Animated.View>
      )}
      <Animated.Image key={`${word}${asked}`} onLoadStart={() => wordRow(word, "loadStart")} onError={({ nativeEvent: { error } }) => { wordRow(word, `error ${error}`); onError(); }} onLoad={() => { wordRow(word, "load"); onLoad?.(); }} testID={word === "bomb" ? "bomb-word" : word === "royal_straight" ? "royal-word" : `run-word-${word}`} source={art()} resizeMode="stretch" fadeDuration={0} style={[{ width: w, height: h }, style]} />
    </View>
  );
}

const styles = StyleSheet.create({ at: { position: "absolute", zIndex: Layer.moment }, plain: { alignItems: "center" } });
