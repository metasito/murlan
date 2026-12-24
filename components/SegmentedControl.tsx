import React from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { Menu, Colors, pressDim, Radius, Selected, Spacing, TOUCH_TARGET_MIN, Type } from "@/lib/theme";
import { a11yHidden, a11yRoving, a11yState } from "@/lib/a11y";
import { uiFeedback } from "@/lib/device/feedback";

interface Segment<K extends string> {
  key: K;
  label: string;
}

interface SegmentedControlProps<K extends string> {
  segments: readonly Segment<K>[];
  selected: K;
  onSelect: (key: K) => void;
  testID?: string;
}

/** A row of mutually exclusive views of one screen, exposed as tabs. */
export function SegmentedControl<K extends string>({ segments, selected, onSelect, testID }: SegmentedControlProps<K>) {
  return (
    <View style={styles.track} accessibilityRole="tablist" testID={testID}>
      {segments.map((s) => {
        const active = s.key === selected;
        return (
          <Pressable
            key={s.key}
            testID={testID ? `${testID}-${s.key}` : undefined}
            onPress={() => {
              uiFeedback("selection");
              onSelect(s.key);
            }}
            accessibilityLabel={s.label}
            {...a11yState({ role: "tab", selected: active })}
            {...a11yRoving(active)}
            style={pressDim(styles.segment, active && styles.segmentActive)}
          >
            <Text style={[styles.label, active && styles.labelActive]} {...a11yHidden()}>
              {s.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  track: {
    flexDirection: "row",
    gap: Spacing.xxs,
    padding: Spacing.xxs,
    borderRadius: Radius.md,
    backgroundColor: Menu.well,
    borderWidth: 1,
    borderColor: Menu.wellEdge,
  },
  segment: {
    flex: 1,
    minHeight: TOUCH_TARGET_MIN,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: Radius.sm,
    borderWidth: 1,
    borderColor: Colors.bgClear,
  },
  segmentActive: Selected,
  label: { ...Type.label, color: Colors.textSecondary },
  labelActive: { color: Colors.chosenInk },
});
