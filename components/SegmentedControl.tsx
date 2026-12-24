import React from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { Enamel, Font, FontSize, pressDim, Radius, Spacing, Surface, TOUCH_TARGET_MIN } from "@/lib/theme";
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
  track: { ...Surface.sunk, flexDirection: "row", padding: Spacing.xxs, borderRadius: Radius.md },
  segment: {
    flex: 1,
    minWidth: TOUCH_TARGET_MIN,
    minHeight: TOUCH_TARGET_MIN,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: Radius.sm,
  },
  segmentActive: Surface.ivory,
  label: { fontFamily: Font.title, fontSize: FontSize.sm, color: Enamel.track.ink },
  labelActive: { color: Enamel.ivory.ink },
});
