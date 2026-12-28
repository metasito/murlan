import React, { createContext, useContext } from "react";
import { StyleSheet, View, type ViewProps } from "react-native";
import { Radius, Surface } from "@/lib/theme";

/** Whether everything under this already stands on a slab, so that nothing in it is given one of its own. */
export const OnSlab = createContext(false);
export const useOnSlab = (): boolean => useContext(OnSlab);

/** The one surface long words and lists stand on: a wide slab of black enamel. What scrolls on it, it `clips` in a box of its own: with its shadow it may not clip itself (components/parts/Frame.tsx). */
export function Panel({ style, clips, children, ...rest }: ViewProps & { clips?: boolean }) {
  return (
    <View {...rest} style={[styles.panel, style]}>
      {clips ? <View style={styles.clip}>{children}</View> : children}
    </View>
  );
}

const styles = StyleSheet.create({
  panel: { ...Surface.ground, borderRadius: Radius.lg },
  clip: { flexGrow: 1, flexShrink: 1, minHeight: 0, borderRadius: Radius.lg, overflow: "hidden" },
});
