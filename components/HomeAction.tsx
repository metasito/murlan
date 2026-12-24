import React from "react";
import { Pressable, StyleSheet, Text } from "react-native";
import Animated, { useAnimatedStyle, withTiming } from "react-native-reanimated";
import type { Box } from "@/components/homeCardField";
import { a11yHidden, a11yState } from "@/lib/a11y";
import { usePrefersReducedMotion } from "@/lib/accessibility";
import { uiFeedback } from "@/lib/device/feedback";
import { useOwnedValue } from "@/lib/motion";
import { Font, Menu, Motion, TABLE_FONT_SCALE_MAX } from "@/lib/theme";

const CORNER = 15;
const SIDE = 5;
const PRESS_TRAVEL = 4;
const LIP = 1.5;
const WORD = 22;
/** A sentence in the button is set smaller than its one word, over two lines where it needs them. */
const SENTENCE = 17;
const SENTENCE_LINES = 2;
const LEADING = 1.12;

/** Home's one button: the thing the card in front does. */
export function HomeActionButton({
  text,
  sentence,
  label,
  box,
  k,
  onPress,
}: {
  text: string;
  /** The text is more than the one word that says play. */
  sentence: boolean;
  /** What it is called in full: `text` is part of it. */
  label: string;
  box: Box;
  k: number;
  onPress: () => void;
}) {
  const reduceMotion = usePrefersReducedMotion();
  const press = useOwnedValue(0);
  const setPress = (down: boolean) => {
    if (!reduceMotion) press.set(withTiming(down ? 1 : 0, { duration: Motion.duration.flash }));
  };
  const top = useAnimatedStyle(() => ({ transform: [{ translateY: press.get() * PRESS_TRAVEL * k }] }));
  const size = (sentence ? SENTENCE : WORD) * k;
  return (
    <Pressable
      testID="home-hero"
      onPressIn={() => setPress(true)}
      onPressOut={() => setPress(false)}
      onPress={() => {
        uiFeedback("light");
        onPress();
      }}
      accessibilityLabel={label}
      {...a11yState({ role: "button" })}
      style={[styles.button, { left: box.x, top: box.y, width: box.w, height: box.h, borderRadius: CORNER * k }]}
    >
      <Animated.View style={[styles.top, { bottom: SIDE * k, borderRadius: CORNER * k, borderTopWidth: LIP * k, paddingHorizontal: SIDE * k }, top]}>
        <Text
          {...a11yHidden()}
          numberOfLines={sentence ? SENTENCE_LINES : 1}
          adjustsFontSizeToFit
          maxFontSizeMultiplier={TABLE_FONT_SCALE_MAX}
          style={[styles.text, !sentence && styles.word, { fontSize: size, lineHeight: size * LEADING }]}
        >
          {text}
        </Text>
      </Animated.View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: { position: "absolute", backgroundColor: Menu.actionSide },
  top: {
    position: "absolute",
    left: 0,
    right: 0,
    top: 0,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: Menu.action,
    borderTopColor: Menu.actionLit,
  },
  text: { fontFamily: Font.title, color: Menu.actionInk, textAlign: "center" },
  word: { fontFamily: Font.display },
});
