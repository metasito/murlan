// One settings row for the settings menu and the table's settings sheet. The sheet passes `scale`
// and gets capped text (TableText); the menu leaves it out and gets plain text at scale 1.
import React from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import { TableText } from "@/components/table/TableText";
import { physicalTouchTarget, tableFontSize } from "@/components/cardFaceModel";
import { Colors, Font, FontSize, IconSize, Spacing } from "@/lib/theme";
import { a11yHidden, a11yState, useA11yHint } from "@/lib/a11y";
import { uiFeedback } from "@/lib/device/feedback";

const ICON_GUTTER = 22;
const HAIRLINE_INSET = ICON_GUTTER + Spacing.cosy;

export function SettingsRow({
  icon,
  label,
  hint,
  scale,
  stacked = false,
  flush = false,
  testID,
  onPress,
  checked,
  a11yLabel,
  a11yHint,
  children,
}: {
  icon: React.ComponentProps<typeof Ionicons>["name"];
  label: string;
  /** A second line under the label, visible rather than screen-reader-only. */
  hint?: string;
  scale?: number;
  stacked?: boolean;
  /** A stacked row's children start at the row's own edge instead of under its label. */
  flush?: boolean;
  testID?: string;
  /** Makes the whole row one switch: pressing it toggles, and `checked` is what it reads. */
  onPress?: () => void;
  checked?: boolean;
  /** When the row's own word is too terse spoken aloud. */
  a11yLabel?: string;
  a11yHint?: string;
  children?: React.ReactNode;
}) {
  const a11y = useA11yHint(a11yHint);
  const s = scale ?? 1;
  const left = (
    <View style={[styles.left, { gap: Spacing.cosy * s }]} {...a11yHidden()}>
      <Ionicons name={icon} size={tableFontSize(IconSize.m, s)} color={Colors.textSecondary} style={{ width: ICON_GUTTER * s, textAlign: "center" }} {...a11yHidden()} />
      <View style={styles.labels}>
        {scale === undefined ? (
          <Text numberOfLines={1} style={[styles.label, { fontSize: tableFontSize(FontSize.md, s) }]}>
            {label}
          </Text>
        ) : (
          <TableText numberOfLines={1} style={[styles.label, { fontSize: tableFontSize(FontSize.md, s) }]}>
            {label}
          </TableText>
        )}
        {hint &&
          (scale === undefined ? (
            <Text numberOfLines={2} style={[styles.hint, { fontSize: tableFontSize(FontSize.xs, s) }]}>
              {hint}
            </Text>
          ) : (
            <TableText numberOfLines={1} style={[styles.hint, { fontSize: tableFontSize(FontSize.xs, s) }]}>
              {hint}
            </TableText>
          ))}
      </View>
    </View>
  );
  const box = { paddingVertical: Spacing.sm * s, gap: Spacing.sm * s, minHeight: physicalTouchTarget(s) };
  if (stacked) {
    return (
      <View testID={testID} style={[{ paddingVertical: Spacing.sm * s }, scale === undefined && styles.stackedMenu]}>
        {left}
        <View style={flush ? undefined : { marginLeft: (ICON_GUTTER + Spacing.cosy) * s }}>{children}</View>
      </View>
    );
  }
  const body = (
    <>
      {left}
      {children}
    </>
  );
  return onPress ? (
    <>
      <Pressable
        testID={testID}
        // After the change, as in `Toggle`.
        onPress={() => {
          onPress();
          uiFeedback("selection");
        }}
        accessibilityLabel={a11yLabel ?? label}
        {...a11yState({ role: "switch", checked })}
        {...a11y.props}
        style={({ pressed }) => [styles.row, box, pressed && styles.pressed]}
      >
        {body}
      </Pressable>
      {a11y.node}
    </>
  ) : (
    <View testID={testID} style={[styles.row, box]}>
      {body}
    </View>
  );
}

/** The line between two rows of one group, starting under the labels. */
export function SettingsHairline({ scale = 1 }: { scale?: number }) {
  return <View style={[styles.hairline, { marginLeft: HAIRLINE_INSET * scale }]} />;
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  stackedMenu: { gap: Spacing.sm },
  pressed: { backgroundColor: Colors.goldGhost },
  left: { flex: 1, flexDirection: "row", alignItems: "center" },
  labels: { flexShrink: 1 },
  label: { fontFamily: Font.rajdhaniSemiBold, color: Colors.text },
  hint: { fontFamily: Font.inter, color: Colors.textMuted },
  hairline: { height: StyleSheet.hairlineWidth, backgroundColor: Colors.borderStrong },
});
