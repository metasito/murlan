import React, { type ReactNode } from "react";
import { ScrollView, StyleSheet } from "react-native";
import { useFontScale } from "@/lib/device/orientation";
import { textRoom } from "@/components/textRoomModel";

export const useTextRoom = (): number => textRoom(useFontScale());

/** Scrolls what stands taller than the window for large text; `height` is all of it. Nothing at all where it fits. */
export function TallRoom({ by, height, children }: { by: number; height: number; children: ReactNode }) {
  if (by === 1) return children;
  return (
    <ScrollView testID="tall-room" style={styles.whole} contentContainerStyle={{ height }} keyboardShouldPersistTaps="handled">
      {children}
    </ScrollView>
  );
}

const styles = StyleSheet.create({ whole: StyleSheet.absoluteFill });
