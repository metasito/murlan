import React from "react";
import { StyleSheet, View } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import { boxStyle } from "@/components/boxStyle";
import { tableFontSize } from "@/components/cardFaceModel";
import type { Rect } from "@/components/tableLayout";
import { a11yGroup, a11yHidden } from "@/lib/a11y";
import { useTranslation } from "@/lib/i18n";
import { Font, FontSize, IconSize, Spacing, TableLook } from "@/lib/theme";
import { TableText } from "./TableText";

/** How many are watching the match, for those who play it. */
export function Watchers({ at, scale: u, count }: { at: Rect; scale: number; count: number }) {
  const { tn } = useTranslation();
  return (
    <View testID="watchers" pointerEvents="none" style={[styles.line, boxStyle(at), { gap: Spacing.xs * u }]} {...a11yGroup(tn("gameTable.watchersA11yLabel", count))}>
      <Ionicons name="eye-outline" size={tableFontSize(IconSize.s, u)} color={TableLook.ivory} {...a11yHidden()} />
      <TableText style={[styles.count, { fontSize: tableFontSize(FontSize.sm, u) }]} {...a11yHidden()}>{count}</TableText>
    </View>
  );
}

const styles = StyleSheet.create({
  line: { position: "absolute", flexDirection: "row", alignItems: "center", justifyContent: "center" },
  count: { fontFamily: Font.tableBold, color: TableLook.ivory },
});
