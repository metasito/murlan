import React from "react";
import { StyleSheet, type StyleProp, type ViewStyle } from "react-native";
import { Pressable } from "@/components/parts/Pressable";
import Animated from "react-native-reanimated";
import { IS_KEY } from "@/components/parts/keyInput";
import { useSink } from "@/components/parts/press";
import { a11yHidden, a11yRoving, a11yState } from "@/lib/a11y";
import { uiFeedback } from "@/lib/device/feedback";
import { TOUCH_TARGET_MIN } from "@/lib/theme";

const TRAVEL = 3;

/** One of several to choose between, shown by its picture. `style` places and sizes it; the group round it is a radiogroup. */
export function PictureChoice({ label, selected, onPress, style, filled = false, children }: { label: string; selected: boolean; onPress: () => void; style: StyleProp<ViewStyle>; /** What stands on it is as large as the key. */ filled?: boolean; children: React.ReactNode }) {
  const { sunk, sink } = useSink(TRAVEL);
  return (
    <Pressable
      onPressIn={sink.onPressIn}
      onPressOut={sink.onPressOut}
      onPress={() => {
        uiFeedback("selection");
        onPress();
      }}
      {...a11yState({ role: "radio", selected })}
      {...a11yRoving(selected)}
      {...IS_KEY}
      accessibilityLabel={label}
      style={[styles.choice, style]}
    >
      <Animated.View style={[filled && styles.filled, sunk]} {...a11yHidden()}>{children}</Animated.View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  choice: { minWidth: TOUCH_TARGET_MIN, minHeight: TOUCH_TARGET_MIN },
  filled: { flex: 1 },
});
