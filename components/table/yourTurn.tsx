import { useEffect, useRef, type RefObject } from "react";
import { StyleSheet, View } from "react-native";
import Animated, { cancelAnimation, Easing, ReduceMotion, useAnimatedStyle, withDelay, withTiming } from "react-native-reanimated";
import { tableFontSize } from "@/components/cardFaceModel";
import type { TableLayout } from "@/components/tableLayout";
import { a11yHidden } from "@/lib/a11y";
import { usePrefersReducedMotion } from "@/lib/accessibility";
import { useTranslation } from "@/lib/i18n";
import { useOwnedValue } from "@/lib/motion";
import { Font, TableLook } from "@/lib/theme";
import type { CountdownClock } from "./countdown";
import { TableText } from "./TableText";
import { reminderMs, TURN_WORD_MS, turnWordPose } from "./turnWord";

const WORD_FS = 25;
const DEEP = 2;
const RISE = 12;
const SAID = () => withTiming(TURN_WORD_MS, { duration: TURN_WORD_MS, easing: Easing.linear, reduceMotion: ReduceMotion.Never });

/**
 * "Your turn" on the cloth between the pile and the hand as the turn comes, gone after a second, and
 * once more where half the clock passes untouched. It lies under every card, so it covers none.
 */
export function YourTurn({ at, scale, turn, afterMs, clock, timed, touched }: {
  at: TableLayout["bombWord"];
  scale: number;
  /** Names the viewer's turn, null while it is not theirs to play. */
  turn: string | null;
  /** What else has the place first. */
  afterMs: number;
  clock: CountdownClock;
  timed: boolean;
  /** The last turn the viewer touched the table in. */
  touched: RefObject<string | null>;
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
  const style = useAnimatedStyle(() => {
    const { opacity, below } = turnWordPose(elapsed.value, reduceMotion);
    return { opacity, transform: [{ translateY: below * RISE * scale }] };
  });
  return (
    <View testID="your-turn" pointerEvents="none" {...a11yHidden()} style={[styles.at, { top: at.y, height: at.h }]}>
      <Animated.View style={style}>
        <TableText numberOfLines={1} style={[styles.word, { fontSize: tableFontSize(WORD_FS, scale), lineHeight: at.h, textShadowOffset: { width: 0, height: DEEP * scale } }]}>
          {t("gameShared.yourTurn")}
        </TableText>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  at: { position: "absolute", left: 0, right: 0, alignItems: "center" },
  // Android draws no shadow of radius 0.
  word: { fontFamily: Font.display, textAlign: "center", color: TableLook.gold, textShadowColor: TableLook.goldSide, textShadowRadius: 1 },
});
