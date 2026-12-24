import React, { type ReactNode } from "react";
import { ActivityIndicator, StyleSheet, View } from "react-native";
import type { HomeMode } from "@/components/homeMenuModel";
import { RoomBackdrop } from "@/components/RoomBackdrop";
import { NEUTRAL_ROOM, RoomModeProvider } from "@/components/roomMode";
import { Colors, Spacing } from "@/lib/theme";

/** A screen not known yet: the room it will stand in, a wheel, and what the wait is for. */
export function RoomWait({ room = NEUTRAL_ROOM, children }: { room?: HomeMode; children?: ReactNode }) {
  return (
    <RoomModeProvider mode={room}>
      <View style={styles.wait}>
        <RoomBackdrop />
        <ActivityIndicator color={Colors.accentText} />
        {children}
      </View>
    </RoomModeProvider>
  );
}

const styles = StyleSheet.create({
  wait: { flex: 1, alignItems: "center", justifyContent: "center", gap: Spacing.lg },
});
