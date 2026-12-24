import React from "react";
import { StyleSheet, View } from "react-native";
import { Room } from "@/components/HomeBackdrop";
import { useRoomMode } from "@/components/roomMode";
import { a11yHidden } from "@/lib/a11y";
import { Menu, withAlpha } from "@/lib/theme";

/** The room a screen stands in: home's own picture, quieter under words. */
export function RoomBackdrop() {
  const mode = useRoomMode();
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none" {...a11yHidden()}>
      <Room key={mode} mode={mode} first />
      <View style={[StyleSheet.absoluteFill, styles.quiet]} />
    </View>
  );
}

const styles = StyleSheet.create({
  quiet: { backgroundColor: withAlpha(Menu.shade, Menu.quiet) },
});
