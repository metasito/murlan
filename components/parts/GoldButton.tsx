import React, { type ReactNode } from "react";
import { StyleSheet, Text, View, type StyleProp, type ViewStyle } from "react-native";
import { Pressable } from "@/components/parts/Pressable";
import Animated, { type AnimatedStyle } from "react-native-reanimated";
import { IS_KEY } from "@/components/parts/keyInput";
import { useSink } from "@/components/parts/press";
import { a11yHidden, a11yState, useA11yHint } from "@/lib/a11y";
import { uiFeedback, type UiFeedbackKind } from "@/lib/device/feedback";
import { Enamel, Font, Radius, TOUCH_TARGET_MIN, TEXT_FIT_MIN_SCALE } from "@/lib/theme";

export const KEY_CORNER = Radius.key;
export const SIDE = 5;
const LIP = 1.5;
const LEADING = 1.2;

export type KeyTone = "gold" | "quiet" | "red" | "redOff" | "off";

/**
 * The gold key itself, for whatever answers its own press: `sunk` is `useSink`'s style, or none for a
 * key that only stands there. The words on it take `Enamel[tone].ink`.
 */
export function KeyFace({
  tone,
  k = 1,
  sunk,
  hugs = false,
  testID,
  style,
  children,
}: {
  tone: KeyTone;
  /** How large the design is drawn here. */
  k?: number;
  sunk?: AnimatedStyle<ViewStyle>;
  /** As wide as what it holds; otherwise it fills the size it is given, and has none of its own. */
  hugs?: boolean;
  testID?: string;
  style?: StyleProp<ViewStyle>;
  children?: ReactNode;
}) {
  const { face, side, lip } = Enamel[tone];
  const corner = { borderRadius: KEY_CORNER * k };
  return (
    <View testID={testID} style={[corner, { backgroundColor: side }, style]}>
      <Animated.View style={[styles.face, hugs ? style && styles.whole : styles.fills, corner, hugs ? { marginBottom: SIDE * k } : { bottom: SIDE * k }, { borderTopWidth: LIP * k, paddingHorizontal: SIDE * k, backgroundColor: face, borderTopColor: lip }, sunk]}>
        {children}
      </Animated.View>
    </View>
  );
}

/** How far a gold key goes down under the finger, `k` times. */
export const KEY_TRAVEL = SIDE - 1;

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
  tone?: Exclude<KeyTone, "off">;
  /** How large the design is drawn here. */
  k?: number;
  /** What it is called in full: `text` is part of it. */
  label?: string;
  hint?: string;
  onPress: () => void;
  /** Null where the press answers with its outcome's own. */
  feedback?: UiFeedbackKind | null;
  disabled?: boolean;
  testID?: string;
  style?: StyleProp<ViewStyle>;
  /** In the text's place: a glyph beside it, or one word turning into another. */
  children?: ReactNode;
}) {
  const { sunk, sink } = useSink(KEY_TRAVEL * k);
  const hinted = useA11yHint(hint);
  const drawn = disabled ? "off" : tone;
  return (
    <Pressable
      testID={testID}
      onPressIn={sink.onPressIn}
      onPressOut={sink.onPressOut}
      onPress={() => {
        if (feedback) uiFeedback(feedback);
        onPress();
      }}
      disabled={disabled}
      accessibilityLabel={label}
      {...hinted.props}
      {...a11yState({ role: "button", disabled })}
      {...IS_KEY}
      style={[styles.key, style]}
    >
      <KeyFace tone={drawn} k={k} sunk={sunk} style={styles.fill}>
        <View style={styles.words} {...a11yHidden()}>
          {children ?? <GoldText text={text} size={size} lines={lines} color={Enamel[drawn].ink} />}
        </View>
      </KeyFace>
      {hinted.node}
    </Pressable>
  );
}

export function GoldText({ text, size, lines = 1, color = Enamel.gold.ink }: { text: string; size: number; lines?: number; color?: string }) {
  return (
    <Text
      numberOfLines={lines}
      adjustsFontSizeToFit minimumFontScale={TEXT_FIT_MIN_SCALE}
      style={[styles.text, { fontSize: size, lineHeight: size * LEADING, color }]}
    >
      {text}
    </Text>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  words: { alignSelf: "stretch", flex: 1, alignItems: "center", justifyContent: "center" },
  key: { minWidth: TOUCH_TARGET_MIN, minHeight: TOUCH_TARGET_MIN },
  fills: { position: "absolute", left: 0, right: 0, top: 0, overflow: "hidden" },
  // Only in a height it is given: in none, a phone's layout makes `flex: 1` no height at all, and `flexGrow` all there is on the page.
  whole: { flexGrow: 1 },
  face: { alignItems: "center", justifyContent: "center" },
  text: { fontFamily: Font.display, textAlign: "center" },
});
