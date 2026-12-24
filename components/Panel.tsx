import React from "react";
import { StyleSheet, View, type ViewProps } from "react-native";
import { useRoomMode } from "@/components/roomMode";
import { Menu, PanelEdge, Radius } from "@/lib/theme";

/** The one surface words and controls stand on: the room's own hue, dark, lit along its upper edge. */
export function Panel({ style, ...rest }: ViewProps) {
  const mode = useRoomMode();
  return <View {...rest} style={[styles.panel, { backgroundColor: Menu.surface[mode] }, style]} />;
}

const styles = StyleSheet.create({
  panel: { borderRadius: Radius.lg, boxShadow: PanelEdge },
});
