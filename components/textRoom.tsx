import React, { type ReactNode } from "react";
import { ScrollView, StyleSheet, type ViewStyle } from "react-native";
import { useFontScale } from "@/lib/device/orientation";
import { textRoom } from "@/components/textRoomModel";

export const useTextRoom = (): number => textRoom(useFontScale());

/** For a list row whose name and figures stand side by side: past what fits, the figures go under the name. */
export function useLargeRow(): { row: ViewStyle; words: ViewStyle } | undefined {
  const fontScale = useFontScale();
  return useTextRoom() === 1 ? undefined : { row: styles.wraps, words: { minWidth: WORDS_MIN * fontScale } };
}

/** Scrolls what stands taller than the window for large text; `height` is all of it. Nothing at all where it fits. */
export function TallRoom({ by, height, children }: { by: number; height: number; children: ReactNode }) {
  if (by === 1) return children;
  return (
    <ScrollView testID="tall-room" style={styles.whole} contentContainerStyle={{ height }} keyboardShouldPersistTaps="handled">
      {children}
    </ScrollView>
  );
}

const WORDS_MIN = 72;

const styles = StyleSheet.create({ whole: StyleSheet.absoluteFill, wraps: { flexWrap: "wrap" } });
