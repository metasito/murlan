import React, { createContext, useContext } from "react";
import { StyleSheet, View, type ViewProps } from "react-native";
import { Radius, Surface } from "@/lib/theme";

/** Whether everything under this already stands on a slab, so that nothing in it is given one of its own. */
export const OnSlab = createContext(false);
export const useOnSlab = (): boolean => useContext(OnSlab);

/** The one surface long words and lists stand on: a wide slab of black enamel. */
export function Panel({ style, ...rest }: ViewProps) {
  return <View {...rest} style={[styles.panel, style]} />;
}

const styles = StyleSheet.create({
  panel: { ...Surface.ground, borderRadius: Radius.lg },
});
