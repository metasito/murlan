import { useEffect, useRef, type RefObject } from "react";
import { StyleSheet, View } from "react-native";
import Animated, { cancelAnimation, Easing, ReduceMotion, useAnimatedStyle, useDerivedValue, withDelay, withTiming, type DerivedValue } from "react-native-reanimated";
import type { WordPlace } from "@/components/tableLayout";
import { a11yHidden } from "@/lib/a11y";
import { usePrefersReducedMotion } from "@/lib/accessibility";
import { useTranslation } from "@/lib/i18n";
import { useOwnedValue } from "@/lib/motion";
import { motionMs } from "@/lib/theme";
import { ClothWord } from "./clothWord";
import type { CountdownClock } from "./countdown";
import { reminderMs, TURN_WORD_MS, turnWordPose } from "./turnWord";

const RISE = 12;
const SAID = () => withTiming(TURN_WORD_MS, { duration: TURN_WORD_MS, easing: Easing.linear, reduceMotion: ReduceMotion.Never });

/**
 * "Your turn" on the cloth between the pile and the hand as the turn comes, gone after a second, and
 * once more where half the clock passes untouched. It lies under every card, and is gone while a chosen one would cover it.
 */
export function YourTurn({ at, scale, turn, afterMs, clock, timed, touched, chosen, refused }: {
  at: WordPlace;
  scale: number;
  /** Names the viewer's turn, null while it is not theirs to play. */
  turn: string | null;
  /** What else has the place first. */
  afterMs: number;
  clock: CountdownClock;
  timed: boolean;
  /** The last turn the viewer touched the table in. */
  touched: RefObject<string | null>;
  /** The viewer's chosen cards, where one would reach the words; null where none does. */
  chosen: DerivedValue<string[]> | null;
  /** Why a move was refused is being said in their place. */
  refused: boolean;
}) {
  const { t } = useTranslation();
  const reduceMotion = usePrefersReducedMotion();
  const elapsed = useOwnedValue(0);
  const first = useRef(afterMs);
  useEffect(() => {
    first.current = afterMs;
  }, [afterMs]);
  useEffect(() => {
    if (turn === null) return;
    elapsed.set(0);
    elapsed.set(withDelay(first.current, SAID(), ReduceMotion.Never));
    return () => {
      cancelAnimation(elapsed);
      elapsed.set(0);
    };
  }, [turn, elapsed]);
  const { seconds, counting, elapsedMs } = clock;
  useEffect(() => {
    if (turn === null || !timed || !counting) return;
    const wait = reminderMs({ seconds, ranMs: elapsedMs() });
    if (wait === null) return;
    const id = setTimeout(() => {
      if (touched.current === turn) return;
      elapsed.set(0);
      elapsed.set(SAID());
    }, wait);
    return () => clearTimeout(id);
  }, [turn, timed, counting, seconds, elapsedMs, touched, elapsed]);
  const makesWay = motionMs("tap", reduceMotion);
  const shown = useDerivedValue(() => {
    const covered = refused || (chosen !== null && chosen.value.length > 0);
    return withTiming(covered ? 0 : 1, { duration: makesWay, reduceMotion: ReduceMotion.Never });
  });
  const style = useAnimatedStyle(() => {
    const { opacity, below } = turnWordPose(elapsed.value, reduceMotion);
    return { opacity: opacity * shown.value, transform: [{ translateY: below * RISE * scale }] };
  });
  return (
    <View testID="your-turn" pointerEvents="none" {...a11yHidden()} style={[styles.at, { top: at.y, height: at.h }]}>
      <Animated.View style={style}>
        <ClothWord mine numberOfLines={1} scale={scale} height={at.h}>
          {t("gameShared.yourTurn")}
        </ClothWord>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  at: { position: "absolute", left: 0, right: 0, alignItems: "center" },
});
