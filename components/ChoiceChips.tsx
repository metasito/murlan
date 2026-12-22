import React from "react";
import { View, Text, Pressable, StyleSheet, type StyleProp, type TextStyle } from "react-native";
import { physicalTouchTarget, tableFontSize } from "@/components/cardFaceModel";
import { Colors, Font, IconSize, type IconStep, Spacing, Radius, FontSize, Selected, TABLE_FONT_SCALE_MAX, Tracking, Type, TOUCH_TARGET_MIN } from "@/lib/theme";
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

const LENGTHS = ["gap", "paddingVertical", "paddingHorizontal", "borderRadius", "letterSpacing"] as const;

/** `style` as the table's sheet draws it at `scale`; a menu passes none and keeps it as it is. */
function atScale(style: StyleProp<TextStyle>, scale: number | undefined): StyleProp<TextStyle> {
  if (scale === undefined) return style;
  const at: { -readonly [K in keyof TextStyle]: TextStyle[K] } = { ...StyleSheet.flatten(style) };
  for (const key of LENGTHS) {
    const length = at[key];
    if (typeof length === "number") at[key] = length * scale;
  }
  if (at.fontSize !== undefined) at.fontSize = tableFontSize(at.fontSize, scale);
  if (at.minHeight !== undefined) at.minWidth = at.minHeight = physicalTouchTarget(scale);
  return at;
}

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
  scale,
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
  /** The table's, inside its settings sheet, as `SettingsRow` takes it: the words are then capped like the table's. */
  scale?: number;
}) {
  const named = a11yLabel
    ? { accessibilityRole: "radiogroup" as const, accessibilityLabel: a11yLabel }
    : {};
  const s = scale ?? 1;
  const cap = scale === undefined ? undefined : TABLE_FONT_SCALE_MAX;
  const open = choices.filter((c) => !disabled && !c.disabled);
  const stop = (open.find((c) => c.value === value) ?? open[0])?.value;
  return (
    <View style={atScale([styles.row, compact && styles.rowCompact, compact && !fill && styles.rowOneLine, disabled && styles.rowDisabled], scale)} {...named}>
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
            style={({ pressed }) => atScale([
              styles.chip,
              fill ? styles.chipFill : twoColumns ? styles.chipHalf : oneColumn ? styles.chipWhole : styles.chipHug,
              compact && styles.chipCompact,
              compact && !fill && styles.chipOneLine,
              active && styles.chipActive,
              choice.disabled && styles.chipDisabled,
              pressed && styles.chipPressed,
            ], scale)}
          >
            {choice.disabled ? (
              <Ionicons name="lock-closed" size={tableFontSize(IconSize[iconStep], s)} color={Colors.textMuted} {...a11yHidden()} />
            ) : (
              choice.icon?.(active)
            )}
            <Text
              maxFontSizeMultiplier={cap}
              {...a11yHidden()}
              numberOfLines={lines}
              style={atScale([
                lines > 1 && styles.labelWrapping,
                weightStyles[weight],
                compact && weight === "digit" && styles.digitCompact,
                active && styles.labelActive,
                choice.disabled && styles.labelDisabled,
              ], scale)}
            >
              {choice.label}
            </Text>
            {choice.detail ? (
              <Text maxFontSizeMultiplier={cap} {...a11yHidden()} style={atScale([styles.detail, active && styles.detailActive], scale)}>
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
