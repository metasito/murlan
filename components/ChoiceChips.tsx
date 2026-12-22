import React from "react";
import { View, Text, Pressable, StyleSheet } from "react-native";
import { Colors, Font, IconSize, type IconStep, Spacing, Radius, FontSize, Selected, Tracking, Type, TOUCH_TARGET_MIN } from "@/lib/theme";
import { a11yHidden, a11yRoving, a11yState } from "@/lib/a11y";
import { uiFeedback } from "@/lib/device/feedback";
import Ionicons from "@expo/vector-icons/Ionicons";

export interface Choice<T> {
  value: T;
  label: string;
  /** The second line, smaller, under the label. */
  detail?: string;
  /** Spoken instead of the label, where the label alone is a bare digit. */
  a11yLabel?: string;
  /** The caller builds it, so an icon name stays a literal `scripts/iconSubsetChars.mjs` can see. */
  icon?: (active: boolean) => React.ReactNode;
  /** Offered but not choosable, and never shown selected; the row's own `disabled` dims every chip. */
  disabled?: boolean;
}

/** How much the label weighs: a bare count reads bigger than a sentence. */
type Weight = "caption" | "label" | "title" | "digit";

export function ChoiceChips<T extends string | number>({
  choices,
  value,
  onChange,
  weight = "label",
  fill = true,
  compact = false,
  disabled = false,
  lines = 1,
  iconStep = "s",
  twoColumns = false,
  oneColumn = false,
  a11yLabel,
}: {
  choices: Choice<T>[];
  value: T;
  onChange: (value: T) => void;
  weight?: Weight;
  /** Each chip takes an equal share of the row; off, they size to their words. */
  fill?: boolean;
  compact?: boolean;
  disabled?: boolean;
  /** How many lines a label may wrap to before it is cut. */
  lines?: number;
  /** The lock's size, so it sits level with a neighbouring chip's own icon. */
  iconStep?: IconStep;
  /** Chips sized to their words share the row two to a line, a third aligned under the first. */
  twoColumns?: boolean;
  /** Each chip a full-width row, where a column has no room for two. */
  oneColumn?: boolean;
  /** Names the set where no visible label does. The row carries the role that makes it reachable. */
  a11yLabel?: string;
}) {
  const named = a11yLabel
    ? { accessibilityRole: "radiogroup" as const, accessibilityLabel: a11yLabel }
    : {};
  const open = choices.filter((c) => !disabled && !c.disabled);
  const stop = (open.find((c) => c.value === value) ?? open[0])?.value;
  return (
    <View style={[styles.row, compact && styles.rowCompact, compact && !fill && styles.rowOneLine, disabled && styles.rowDisabled]} {...named}>
      {choices.map((choice) => {
        const active = choice.value === value && !choice.disabled;
        const off = disabled || !!choice.disabled;
        return (
          <Pressable
            key={String(choice.value)}
            onPress={() => {
              uiFeedback("selection");
              onChange(choice.value);
            }}
            disabled={off}
            accessibilityLabel={choice.a11yLabel ?? choice.label}
            {...a11yState({ role: "radio", selected: active, disabled: off })}
            {...a11yRoving(choice.value === stop)}
            style={({ pressed }) => [
              styles.chip,
              fill ? styles.chipFill : twoColumns ? styles.chipHalf : oneColumn ? styles.chipWhole : styles.chipHug,
              compact && styles.chipCompact,
              compact && !fill && styles.chipOneLine,
              active && styles.chipActive,
              choice.disabled && styles.chipDisabled,
              pressed && styles.chipPressed,
            ]}
          >
            {choice.disabled ? (
              <Ionicons name="lock-closed" size={IconSize[iconStep]} color={Colors.textMuted} {...a11yHidden()} />
            ) : (
              choice.icon?.(active)
            )}
            <Text
              {...a11yHidden()}
              numberOfLines={lines}
              style={[
                lines > 1 && styles.labelWrapping,
                weightStyles[weight],
                compact && weight === "digit" && styles.digitCompact,
                active && styles.labelActive,
                choice.disabled && styles.labelDisabled,
              ]}
            >
              {choice.label}
            </Text>
            {choice.detail ? (
              <Text {...a11yHidden()} style={[styles.detail, active && styles.detailActive]}>
                {choice.detail}
              </Text>
            ) : null}
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", gap: Spacing.snug, flexWrap: "wrap" },
  rowCompact: { gap: Spacing.xs },
  rowOneLine: { flexWrap: "nowrap" },
  rowDisabled: { opacity: 0.4 },
  chip: {
    minWidth: TOUCH_TARGET_MIN,
    minHeight: TOUCH_TARGET_MIN,
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    alignContent: "center",
    justifyContent: "center",
    gap: Spacing.xs,
    paddingVertical: Spacing.snug,
    paddingHorizontal: Spacing.sm,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Colors.border,
    backgroundColor: Colors.bgSurface,
  },
  chipFill: { flex: 1 },
  chipHug: { maxWidth: "100%" },
  chipHalf: { flexGrow: 1, flexBasis: "48%", maxWidth: "100%" },
  chipWhole: { width: "100%" },
  chipCompact: { paddingVertical: Spacing.xs, paddingHorizontal: Spacing.xs },
  chipOneLine: { paddingHorizontal: Spacing.xxs },
  chipActive: Selected,
  chipPressed: { opacity: 0.8 },
  chipDisabled: { backgroundColor: Colors.bgClear },
  digitCompact: { fontSize: FontSize.lg },
  labelActive: { color: Colors.gold },
  labelDisabled: { color: Colors.textMuted },
  labelWrapping: { textAlign: "center", flexShrink: 1 },
  detail: { ...Type.caption, textAlign: "center", width: "100%" },
  detailActive: { color: Colors.goldLight },
});

const weightStyles = StyleSheet.create({
  caption: { ...Type.caption, color: Colors.textMuted },
  label: { fontFamily: Font.rajdhaniSemiBold, fontSize: FontSize.sm, color: Colors.textSecondary },
  title: {
    fontFamily: Font.rajdhaniBold,
    fontSize: FontSize.md,
    color: Colors.textSecondary,
    letterSpacing: Tracking.title,
    width: "100%",
    textAlign: "center",
  },
  digit: { fontFamily: Font.rajdhaniBold, fontSize: FontSize.xl, color: Colors.textSecondary },
});
