import React, { type ReactNode } from "react";
import { Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import Animated from "react-native-reanimated";
import { useSink } from "@/components/parts/press";
import { a11yState } from "@/lib/a11y";
import { uiFeedback, type UiFeedbackKind } from "@/lib/device/feedback";
import { Enamel, Opacity, TOUCH_TARGET_MIN } from "@/lib/theme";

const CORNER = 12;
/** The solid edge a slab stands on. */
const SIDE = 3;
const SINK = 2;

const EDGE = {
  slab: (k: number) => `inset 0px 1px 0px ${Enamel.slab.lip}, inset 0px 0px 0px 1px ${Enamel.slab.edge}, 0px ${SIDE * k}px 0px ${Enamel.slab.side}`,
  ivory: (k: number) => `0px ${SIDE * k}px 0px ${Enamel.ivory.side}`,
};

/** A piece of black enamel: a name's plate, a notice, a long list's ground; or of ivory: what somebody says. Its size is the caller's, its look is not. */
export function Slab({ k = 1, corner = CORNER, of = "slab", style, testID, children }: { k?: number; corner?: number; of?: keyof typeof EDGE; style?: StyleProp<ViewStyle>; testID?: string; children?: ReactNode }) {
  return (
    <LinearGradient testID={testID} colors={[Enamel[of].lit, Enamel[of].foot]} style={[{ borderRadius: corner * k, boxShadow: EDGE[of](k) }, style]}>
      {children}
    </LinearGradient>
  );
}

/** A slab to press. `style` places and sizes it; `children` stand in its middle. */
export function SlabKey({
  k = 1,
  corner,
  label,
  onPress,
  feedback = "light",
  disabled = false,
  expanded,
  plate,
  testID,
  style,
  children,
}: {
  k?: number;
  corner?: number;
  label: string;
  onPress: () => void;
  feedback?: UiFeedbackKind;
  disabled?: boolean;
  /** Whether what it opens is open. */
  expanded?: boolean;
  /** The side of the slab that shows, where that is less than the target round it. */
  plate?: number;
  testID?: string;
  style?: StyleProp<ViewStyle>;
  children: ReactNode;
}) {
  const { sunk, sink } = useSink(SINK * k);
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
      {...a11yState({ role: "button", disabled, expanded })}
      style={[styles.key, plate !== undefined && styles.round, style, disabled && styles.off]}
    >
      <Animated.View style={[plate === undefined ? styles.fill : { width: plate, height: plate }, sunk]}>
        <Slab k={k} corner={corner} style={styles.middle}>
          <View style={styles.row}>{children}</View>
        </Slab>
      </Animated.View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  key: { minWidth: TOUCH_TARGET_MIN, minHeight: TOUCH_TARGET_MIN },
  round: { alignItems: "center", justifyContent: "center" },
  fill: { flex: 1 },
  middle: { flex: 1, alignItems: "center", justifyContent: "center" },
  row: { flexDirection: "row", alignItems: "center", justifyContent: "center" },
  off: { opacity: Opacity.disabled },
});
