import { useEffect, useRef, type RefObject } from "react";
import { StyleSheet, View } from "react-native";
import Animated, { cancelAnimation, Easing, ReduceMotion, useAnimatedStyle, useDerivedValue, withTiming, type DerivedValue, type SharedValue } from "react-native-reanimated";
import type { WordPlace } from "@/components/tableLayout";
import { a11yHidden } from "@/lib/a11y";
import { usePrefersReducedMotion } from "@/lib/accessibility";
import { useTranslation } from "@/lib/i18n";
import { inPixels, lightInSteps, useOwnedValue } from "@/lib/motion";
import { Motion, motionMs } from "@/lib/theme";
import { ClothWord } from "./clothWord";
import type { CountdownClock } from "./countdown";
import { noticeTiming } from "./noticeModel";
import { reminderMs, TURN_WORD_MS, turnWordPose } from "./turnWord";
import type { LandingSignal } from "./useFlightClock";

const RISE = 12;
/** The words' own time from `wait` before they begin, on one clock. */
const SAID = (wait = 0) => withTiming(TURN_WORD_MS, { duration: wait + TURN_WORD_MS, easing: Easing.linear, reduceMotion: ReduceMotion.Never });

/**
 * "Your turn" on the cloth between the pile and the hand as the turn comes, gone after a second, and
 * once more where half the clock passes untouched. It lies under every card, and is gone while a chosen one would cover it.
 */
export function YourTurn({ at, scale, turn, stuck, taken, after, landing, clock, timed, touched, chosen, refused }: {
  at: WordPlace;
  scale: number;
  /** Names the viewer's turn, null while it is not theirs to play. */
  turn: string | null;
  /** Nothing in the hand answers the pile, and the words say that instead. */
  stuck: boolean;
  /** A label stands in the place now: the words wait until it has faded out. */
  taken: boolean;
  /** The play whose word has the place first, for as long as that is still said. */
  after: string | null;
  landing: SharedValue<LandingSignal>;
  clock: CountdownClock;
  timed: boolean;
  /** The last turn the viewer touched the table in. */
  touched: RefObject<string | null>;
  /** The viewer's chosen cards, where one would reach the words; null where none does. */
  chosen: DerivedValue<string[]> | null;
  /** A refused move's reason or a note is being said in their place. */
  refused: boolean;
}) {
  const { t } = useTranslation();
  const reduceMotion = usePrefersReducedMotion();
  const elapsed = useOwnedValue(0);
  const first = useRef(after);
  useEffect(() => {
    first.current = after;
  }, [after]);
  const calls = taken ? null : turn;
  const leaves = noticeTiming("chip", reduceMotion).exit;
  const freeAt = useRef(0);
  useEffect(() => {
    if (!taken) return;
    return () => {
      freeAt.current = performance.now() + leaves;
    };
  }, [taken, leaves]);
  useEffect(() => {
    if (calls === null) return;
    const now = performance.now();
    const { key, at: landedAt } = landing.get();
    const word = first.current === null ? 0 : Motion.landing.word.end - (key === first.current ? now - landedAt : 0);
    const wait = Math.max(0, word, freeAt.current - now);
    elapsed.set(-wait);
    elapsed.set(SAID(wait));
    return () => {
      cancelAnimation(elapsed);
      elapsed.set(0);
    };
  }, [calls, elapsed, landing]);
  const { seconds, counting, elapsedMs } = clock;
  useEffect(() => {
    if (calls === null || !timed || !counting) return;
    const wait = reminderMs({ seconds, ranMs: elapsedMs() });
    if (wait === null) return;
    const id = setTimeout(() => {
      if (touched.current === calls) return;
      elapsed.set(0);
      elapsed.set(SAID());
    }, wait);
    return () => clearTimeout(id);
  }, [calls, timed, counting, seconds, elapsedMs, touched, elapsed]);
  const makesWay = motionMs("tap", reduceMotion);
  const shown = useDerivedValue(() => {
    const covered = refused || (chosen !== null && chosen.value.length > 0);
    return withTiming(covered ? 0 : 1, { duration: makesWay, reduceMotion: ReduceMotion.Never });
  });
  const style = useAnimatedStyle(() => {
    const { opacity, below } = turnWordPose(elapsed.value, reduceMotion);
    return { opacity: lightInSteps(opacity * shown.value), transform: [{ translateY: inPixels(below, RISE * scale) * RISE * scale }] };
  });
  return (
    <View testID="your-turn" pointerEvents="none" {...a11yHidden()} style={[styles.at, { top: at.y, height: at.h }]}>
      <Animated.View style={style}>
        <ClothWord mine numberOfLines={1} scale={scale} height={at.h}>
          {t(stuck ? "gameTable.nothingToPlay" : "gameShared.yourTurn")}
        </ClothWord>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  at: { position: "absolute", left: 0, right: 0, alignItems: "center" },
});
