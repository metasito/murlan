import React, { useEffect } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import Animated, {
  cancelAnimation,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from "react-native-reanimated";
import { CARD_W, cardRadius } from "@/components/cardFaceModel";
import { CardView, PRESS_RISE, PRESS_TILT } from "@/components/CardView";
import { usePrefersReducedMotion } from "@/lib/accessibility";
import { Colors, Motion, TOUCH_TARGET_MIN } from "@/lib/theme";
import { a11yState, useA11yHint } from "@/lib/a11y";
import { useTranslation } from "@/lib/i18n";
import { cardSpokenName } from "@/lib/cardNames";
import type { Card } from "@/lib/game/gameEngine";

export const LIFT = -14;
const MARK = 3;

interface TutorialCardProps {
  card: Card;
  selected: boolean;
  disabled?: boolean;
  /** Absent for a card shown but not offered: it keeps its name and is no button. */
  onPress?: () => void;
  testID?: string;
  /** One to tap: a line runs round it. */
  marked?: boolean;
  scale?: number;
}

/** A card the tutorial offers to tap: it lifts when selected and rises under the finger. */
export function TutorialCard({ card, selected, disabled = false, onPress, testID, marked = false, scale = 1 }: TutorialCardProps) {
  const { t } = useTranslation();
  const reduceMotion = usePrefersReducedMotion();
  const selectedHint = useA11yHint(selected ? t("cardView.selectedA11yHint") : undefined);
  const translateY = useSharedValue(0);
  const press = useSharedValue(0);
  const interactive = !!onPress && !disabled;

  // Must precede the effects that capture `press` — the React Compiler skips a component that mutates a value an effect captured.
  const handlePressIn = () => {
    press.value = reduceMotion ? 1 : withSpring(1, Motion.spring.pickup);
  };
  const handlePressOut = () => {
    press.value = reduceMotion ? 0 : withSpring(0, Motion.spring.land);
  };

  useEffect(() => {
    const target = selected ? LIFT : 0;
    translateY.value = reduceMotion
      ? withTiming(target, { duration: Motion.duration.tap })
      : withSpring(target, Motion.spring.pickup);
  }, [selected, reduceMotion, translateY]);

  useEffect(
    () => () => {
      cancelAnimation(translateY);
      cancelAnimation(press);
    },
    [translateY, press]
  );

  const animStyle = useAnimatedStyle(() => ({
    transform: [
      { translateY: translateY.value + press.value * PRESS_RISE },
      { rotate: `${press.value * PRESS_TILT}deg` },
    ],
  }));

  return (
    <Animated.View style={animStyle}>
      <Pressable
        testID={testID}
        style={styles.target}
        disabled={!interactive}
        onPress={onPress}
        onPressIn={handlePressIn}
        onPressOut={handlePressOut}
        accessibilityLabel={cardSpokenName(card, t)}
        {...a11yState({ role: onPress ? "button" : undefined, selected, disabled: !interactive })}
        {...selectedHint.props}
      >
        {selectedHint.node}
        <CardView card={card} selected={selected} scale={scale} decorative />
      </Pressable>
      {/* A border: a shadow's spread draws no line on an older Android. */}
      {marked && <View testID="tutorial-mark" pointerEvents="none" style={[styles.mark, { borderRadius: cardRadius(CARD_W(scale)) + MARK }]} />}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  mark: { position: "absolute", left: -MARK, right: -MARK, top: -MARK, bottom: -MARK, borderWidth: MARK, borderColor: Colors.mark },
  target: { minWidth: TOUCH_TARGET_MIN, minHeight: TOUCH_TARGET_MIN },
});
