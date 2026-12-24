import React from "react";
import { StyleSheet, Text, View } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import { SectionLabel } from "@/components/SectionLabel";
import { a11yHidden } from "@/lib/a11y";
import { Colors, FontSize, IconSize, Spacing, Type } from "@/lib/theme";

/** A setting's name and, on its line, what there is to add about the choice: a line of its own would push the rest down. */
export function SettingLabel({ children, note, locked = false }: { children: string; note?: string; /** The note is why part of the choice cannot be made. */ locked?: boolean }) {
  return (
    <View style={styles.row}>
      <SectionLabel>{children}</SectionLabel>
      {note && (
        <View style={styles.note}>
          {locked && <Ionicons name="lock-closed" size={IconSize.s} color={Colors.textMuted} {...a11yHidden()} />}
          <Text style={styles.noteText}>{note}</Text>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: Spacing.sm },
  note: { flexDirection: "row", alignItems: "center", gap: Spacing.xs, flexShrink: 1 },
  noteText: { ...Type.caption, fontSize: FontSize.sm, flexShrink: 1 },
});
