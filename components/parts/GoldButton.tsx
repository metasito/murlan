import React, { type ReactNode } from "react";
import { Pressable, StyleSheet, Text, type StyleProp, type ViewStyle } from "react-native";
import Animated from "react-native-reanimated";
import { useSink } from "@/components/parts/press";
import { a11yHidden, a11yState, useA11yHint } from "@/lib/a11y";
import { uiFeedback, type UiFeedbackKind } from "@/lib/device/feedback";
import { Enamel, Font, TABLE_FONT_SCALE_MAX, TOUCH_TARGET_MIN } from "@/lib/theme";

const CORNER = 15;
const SIDE = 5;
const LIP = 1.5;
const LEADING = 1.12;

/** The one main action of a screen, and in red the one that gives something up. Its size is the caller's. */
export function GoldButton({
  text,
  size,
  lines = 1,
  tone = "gold",
  k = 1,
  label = text,
  hint,
  onPress,
  feedback = "light",
  disabled = false,
  testID,
  style,
  children,
}: {
  text: string;
  /** Of the letters, in points. */
  size: number;
  lines?: number;
  tone?: "gold" | "red";
  /** How large the design is drawn here. */
  k?: number;
  /** What it is called in full: `text` is part of it. */
  label?: string;
  hint?: string;
  onPress: () => void;
  feedback?: UiFeedbackKind;
  disabled?: boolean;
  testID?: string;
  style?: StyleProp<ViewStyle>;
  /** In the text's place, while one word turns into another. */
  children?: ReactNode;
}) {
  const { sunk, sink } = useSink((SIDE - 1) * k);
  const hinted = useA11yHint(hint);
  const { face, side, lip, ink } = disabled ? Enamel.off : Enamel[tone];
  const corner = { borderRadius: CORNER * k };
  return (
    <Pressable
      testID={testID}
      onPressIn={sink.onPressIn}
      onPressOut={sink.onPressOut}
      onPress={() => {
        uiFeedback(feedback);
        onPress();
      }}
      disabled={disabled}
      accessibilityLabel={label}
      {...hinted.props}
      {...a11yState({ role: "button", disabled })}
      style={[styles.key, corner, { backgroundColor: side }, style]}
    >
      <Animated.View style={[styles.face, corner, { bottom: SIDE * k, borderTopWidth: LIP * k, paddingHorizontal: SIDE * k, backgroundColor: face, borderTopColor: lip }, sunk]} {...a11yHidden()}>
        {children ?? <GoldText text={text} size={size} lines={lines} color={ink} />}
      </Animated.View>
      {hinted.node}
    </Pressable>
  );
}

export function GoldText({ text, size, lines = 1, color = Enamel.gold.ink }: { text: string; size: number; lines?: number; color?: string }) {
  return (
    <Text
      numberOfLines={lines}
      adjustsFontSizeToFit
      maxFontSizeMultiplier={TABLE_FONT_SCALE_MAX}
      style={[styles.text, lines === 1 && styles.word, { fontSize: size, lineHeight: size * LEADING, color }]}
    >
      {text}
    </Text>
  );
}

const styles = StyleSheet.create({
  key: { minWidth: TOUCH_TARGET_MIN, minHeight: TOUCH_TARGET_MIN },
  face: { position: "absolute", left: 0, right: 0, top: 0, alignItems: "center", justifyContent: "center", overflow: "hidden" },
  text: { fontFamily: Font.title, textAlign: "center" },
  word: { fontFamily: Font.display },
});
