import React from "react";
import { StyleSheet, Text, type StyleProp, type TextStyle } from "react-native";
import { Enamel, Font, FontSize } from "@/lib/theme";

export function SectionLabel({ children, style }: { children: React.ReactNode; style?: StyleProp<TextStyle> }) {
  return (
    <Text style={[styles.label, style]} accessibilityRole="header">
      {children}
    </Text>
  );
}

const styles = StyleSheet.create({
  label: { fontFamily: Font.small, fontSize: FontSize.sm, color: Enamel.slab.ink },
});
