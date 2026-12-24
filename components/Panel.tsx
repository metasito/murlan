import React from "react";
import { StyleSheet, View, type ViewProps } from "react-native";
import { Radius, Surface } from "@/lib/theme";

/** The one surface long words and lists stand on: a wide slab of black enamel the room shows through a little. */
export function Panel({ style, ...rest }: ViewProps) {
  return <View {...rest} style={[styles.panel, style]} />;
}

const styles = StyleSheet.create({
  panel: { ...Surface.ground, borderRadius: Radius.lg },
});
