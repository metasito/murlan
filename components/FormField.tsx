import React, { ReactNode } from "react";
import { View, Text, StyleSheet, Pressable } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import { a11yHidden, a11yState } from "@/lib/a11y";
import { Colors, FontSize, Opacity, Radius, Spacing, TOUCH_TARGET_MIN, Type } from "@/lib/theme";

type IconName = React.ComponentProps<typeof Ionicons>["name"];

const BODY_LINE_H = FontSize.sm * 1.4;

/**
 * The labelled input row every account screen is built out of. `children` is
 * the field itself rather than a set of input props, because a row can
 * carry more than the input — a reveal-password toggle, an `useA11yHint`
 * node — and those sit inside the same bordered box.
 *
 * Style the field itself with `fieldStyles.input`: the input is the row's
 * whole box, glyph column and edges included, so a tap anywhere on the row
 * lands in it. A trailing control after it overlaps its right padding.
 */
export function FormField({
  label,
  icon,
  children,
}: {
  label: string;
  icon: IconName;
  children: ReactNode;
}) {
  return (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      <View style={styles.row}>
        {children}
        <View style={styles.glyph} pointerEvents="none">
          <Ionicons name={icon} size={ICON} color={Colors.textMuted} {...a11yHidden()} />
        </View>
      </View>
    </View>
  );
}

/**
 * A sentence about what just happened, announced rather than landed on — so
 * it is a live region and never `accessible`, which would make it a leaf
 * with no label of its own to speak.
 */
export function FormNotice({ tone, text }: { tone: "error" | "success"; text: string }) {
  const error = tone === "error";
  return (
    <View style={[styles.notice, error ? styles.noticeError : styles.noticeSuccess]} accessibilityLiveRegion="polite">
      <Ionicons
        name={error ? "alert-circle-outline" : "checkmark-circle-outline"}
        size={NOTICE_ICON}
        color={error ? Colors.dangerDim : Colors.accent}
        {...a11yHidden()}
      />
      <Text style={[styles.noticeText, error ? styles.noticeTextError : styles.noticeTextSuccess]}>{text}</Text>
    </View>
  );
}

/**
 * The quiet way out of a form: a detour (forgot password, already have a
 * code, the legal pages), never the form's own action, which is the gold
 * MenuButton above it.
 */
export function FormLink({
  label,
  onPress,
  disabled = false,
  busyLabel,
}: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  /** Shown instead of the label while the action runs; the spoken name stays `label`. */
  busyLabel?: string;
}) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityLabel={label}
      {...a11yState({ role: "button", disabled, busy: !!busyLabel })}
      style={({ pressed }) => [styles.link, pressed && styles.linkPressed, disabled && styles.linkDisabled]}
    >
      <Text style={styles.linkText} {...a11yHidden()}>
        {busyLabel ?? label}
      </Text>
    </Pressable>
  );
}

const ICON = 18;
const NOTICE_ICON = 14;
/** One step above the touch floor: a form row is typed into, not just tapped. */
const FIELD_H = 52;
const TEXT_INSET = Spacing.wide + ICON + Spacing.snug;

export const fieldStyles = StyleSheet.create({
  input: {
    flex: 1,
    // A web <input> will not shrink below its intrinsic width, which pushes a trailing control out of the row.
    minWidth: 0,
    alignSelf: "stretch",
    paddingLeft: TEXT_INSET,
    paddingRight: Spacing.wide,
    fontFamily: "Inter_400Regular",
    fontSize: FontSize.md,
    color: Colors.text,
  },
  body: { ...Type.body, lineHeight: BODY_LINE_H },
});

const styles = StyleSheet.create({
  field: { gap: Spacing.slim },
  label: { ...Type.label, color: Colors.textSecondary, paddingLeft: Spacing.xxs },
  row: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: Colors.bgCard,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Colors.borderStrong,
    minHeight: FIELD_H,
  },
  glyph: { position: "absolute", left: Spacing.wide, top: 0, bottom: 0, justifyContent: "center" },
  link: {
    alignSelf: "center",
    minHeight: TOUCH_TARGET_MIN,
    paddingHorizontal: Spacing.sm,
    justifyContent: "center",
  },
  linkPressed: { opacity: Opacity.pressed },
  linkDisabled: { opacity: Opacity.disabled },
  linkText: { fontFamily: "Inter_500Medium", fontSize: FontSize.sm, color: Colors.goldLight, textAlign: "center" },
  notice: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.sm,
    borderRadius: Radius.sm,
    padding: Spacing.cosy,
  },
  noticeError: { backgroundColor: Colors.redMuted },
  noticeSuccess: { backgroundColor: Colors.accentMuted },
  noticeText: { fontFamily: "Inter_400Regular", fontSize: FontSize.sm, flex: 1 },
  noticeTextError: { color: Colors.dangerDim },
  noticeTextSuccess: { color: Colors.accent },
});
