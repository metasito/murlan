import React from "react";
import { Text, type StyleProp, type TextStyle } from "react-native";
import { Type } from "@/lib/theme";

export function SectionLabel({ children, style }: { children: React.ReactNode; style?: StyleProp<TextStyle> }) {
  return (
    <Text style={[Type.sectionLabel, style]} accessibilityRole="header">
      {children}
    </Text>
  );
}
