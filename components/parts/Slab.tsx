import React, { type ReactNode } from "react";
import { Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import Animated from "react-native-reanimated";
import { useSink } from "@/components/parts/press";
import { a11yHidden, a11yState, useA11yHint } from "@/lib/a11y";
import { uiFeedback, type UiFeedbackKind } from "@/lib/device/feedback";
import { Enamel, Font, Opacity, TABLE_FONT_SCALE_MAX, TOUCH_TARGET_MIN } from "@/lib/theme";

const CORNER = 12;
/** The solid edge a slab stands on. */
const SIDE = 3;
const SINK = 2;
const LEADING = 1.2;

const edge = (k: number) =>
  `inset 0px 1px 0px ${Enamel.slab.lip}, inset 0px 0px 0px 1px ${Enamel.slab.edge}, 0px ${SIDE * k}px 0px ${Enamel.slab.side}`;
const goldEdge = (k: number) => `inset 0px 1px 0px ${Enamel.gold.lip}, 0px ${SIDE * k}px 0px ${Enamel.gold.side}`;

/** A piece of black enamel: a name's plate, a notice, a bubble, a long list's ground. Its size is the caller's, its look is not. */
export function Slab({ k = 1, corner = CORNER, gold = false, style, children }: { k?: number; corner?: number; /** The one key a row is about, in the gold button's enamel. */ gold?: boolean; style?: StyleProp<ViewStyle>; children?: ReactNode }) {
  return (
    <LinearGradient colors={gold ? [Enamel.gold.face, Enamel.gold.face] : [Enamel.slab.lit, Enamel.slab.foot]} style={[{ borderRadius: corner * k, boxShadow: gold ? goldEdge(k) : edge(k) }, style]}>
      {children}
    </LinearGradient>
  );
}

/** A slab to press. `style` places and sizes it; `children` stand in its middle. */
export function SlabKey({
  k = 1,
  corner,
  label,
  hint,
  role = "button",
  checked,
  onPress,
  feedback = "light",
  disabled = false,
  expanded,
  plate,
  face,
  gold,
  testID,
  style,
  children,
}: {
  k?: number;
  corner?: number;
  label: string;
  hint?: string;
  /** A switch says with `checked` whether it is on. */
  role?: "button" | "switch";
  checked?: boolean;
  onPress: () => void;
  feedback?: UiFeedbackKind;
  disabled?: boolean;
  /** Whether what it opens is open. */
  expanded?: boolean;
  /** The side of the slab that shows, where that is less than the target round it. */
  plate?: number;
  /** How high the slab that shows is, where that is less than the target it stands in the middle of. */
  face?: number;
  gold?: boolean;
  testID?: string;
  style?: StyleProp<ViewStyle>;
  children: ReactNode;
}) {
  const { sunk, sink } = useSink(SINK * k);
  const hinted = useA11yHint(hint);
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
      {...a11yState({ role, disabled, expanded, checked })}
      style={[styles.key, plate !== undefined && styles.round, face !== undefined && styles.low, style]}
    >
      <Animated.View style={[plate !== undefined ? { width: plate, height: plate } : face !== undefined ? { height: face } : styles.fill, sunk]}>
        <Slab k={k} corner={corner} gold={gold} style={styles.middle}>
          <View style={[styles.row, disabled && styles.off]}>{children}</View>
        </Slab>
      </Animated.View>
      {hinted.node}
    </Pressable>
  );
}

/** The words on a slab that is pressed: the key itself says them aloud. */
export function SlabText({ size, lines = 1, children }: { size: number; lines?: number; children: string }) {
  return (
    <Text {...a11yHidden()} numberOfLines={lines} adjustsFontSizeToFit maxFontSizeMultiplier={TABLE_FONT_SCALE_MAX} style={[styles.words, { fontSize: size, lineHeight: size * LEADING }]}>
      {children}
    </Text>
  );
}

const styles = StyleSheet.create({
  key: { minWidth: TOUCH_TARGET_MIN, minHeight: TOUCH_TARGET_MIN },
  round: { alignItems: "center", justifyContent: "center" },
  low: { justifyContent: "center" },
  fill: { flex: 1 },
  middle: { flex: 1, alignItems: "center", justifyContent: "center" },
  row: { flexDirection: "row", alignItems: "center", justifyContent: "center" },
  words: { fontFamily: Font.title, color: Enamel.slab.ink, textAlign: "center" },
  off: { opacity: Opacity.disabled },
});
