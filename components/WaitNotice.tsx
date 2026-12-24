import React from "react";
import { ActivityIndicator, StyleSheet, Text, View } from "react-native";
import { Slab } from "@/components/parts/Slab";
import { a11yHidden } from "@/lib/a11y";
import { Colors, Enamel, Font, FontSize, Spacing } from "@/lib/theme";

/** Something is on its way, said on a piece of black enamel for as long as it takes. */
export function WaitNotice({ children }: { children: string }) {
  return (
    <View accessibilityRole="alert" accessibilityLiveRegion="polite">
    <Slab style={styles.slab}>
      <ActivityIndicator size="small" color={Colors.accentText} {...a11yHidden()} />
      <Text style={styles.text} numberOfLines={1}>
        {children}
      </Text>
    </Slab>
    </View>
  );
}

const styles = StyleSheet.create({
  slab: { flexDirection: "row", alignItems: "center", gap: Spacing.sm, paddingHorizontal: Spacing.md, paddingVertical: Spacing.snug },
  text: { flexShrink: 1, fontFamily: Font.small, fontSize: FontSize.sm, color: Enamel.slab.ink },
});
