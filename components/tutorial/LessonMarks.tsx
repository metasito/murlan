import React from "react";
import { StyleSheet, View } from "react-native";
import { Sunk } from "@/components/parts/Track";
import { a11yGroup } from "@/lib/a11y";
import { Enamel, Spacing } from "@/lib/theme";

const MARK = { w: 14, h: 4, ahead: 0.24 };
const CORNER = 8;

/** How far the lesson has come: a mark for each of its steps, ivory up to the one it is at. */
export function LessonMarks({ step, of, label }: { step: number; of: number; label: string }) {
  return (
    <View testID="tutorial-marks" style={styles.track} {...a11yGroup(label)}>
      <Sunk corner={CORNER} />
      {Array.from({ length: of }, (_, i) => (
        <View key={i} style={[styles.mark, i > step && styles.ahead]} />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  track: { flexDirection: "row", alignSelf: "flex-start", maxWidth: "100%", gap: Spacing.xs, padding: Spacing.sm },
  mark: { flexShrink: 1, width: MARK.w, height: MARK.h, borderRadius: MARK.h / 2, backgroundColor: Enamel.ivory.lit },
  ahead: { opacity: MARK.ahead },
});
