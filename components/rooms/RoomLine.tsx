import React, { type ReactNode } from "react";
import { StyleSheet, Text, View } from "react-native";
import type { Box } from "@/components/homeCardField";
import { Arriving } from "@/components/rooms/Arriving";
import { Font, Menu, TABLE_FONT_SCALE_MAX } from "@/lib/theme";

const SIZE = { small: 14, large: 22 };
const LEADING = 1.25;

/** A sentence of a room, on the wall itself. */
export function RoomWords({ children, k = 1, large = false, lines = 2, testID, role }: { children: string; k?: number; large?: boolean; lines?: number; testID?: string; role?: "alert" }) {
  const size = Math.max(SIZE.small, (large ? SIZE.large : SIZE.small) * k);
  return (
    <Text
      testID={testID}
      accessibilityRole={role}
      numberOfLines={lines}
      maxFontSizeMultiplier={TABLE_FONT_SCALE_MAX}
      style={[styles.words, large ? styles.large : styles.small, { fontSize: size, lineHeight: size * LEADING }]}
    >
      {children}
    </Text>
  );
}

/** What a room says about itself, in the middle under its places. */
export function RoomLine({ box, children }: { box: Box; children: ReactNode }) {
  return (
    <Arriving beat="words" x={box.x} y={box.y} style={[styles.line, { width: box.w, height: box.h }]}>
      <View style={styles.inside}>{children}</View>
    </Arriving>
  );
}

const styles = StyleSheet.create({
  line: { alignItems: "center", justifyContent: "center", pointerEvents: "box-none" },
  inside: { alignItems: "center" },
  words: { textAlign: "center" },
  small: { fontFamily: Font.textStrong, color: Menu.line },
  large: { fontFamily: Font.title, color: Menu.words },
});
