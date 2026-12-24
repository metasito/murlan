import React, { isValidElement, ReactNode, useState } from "react";
import { View, Text, StyleSheet, Platform } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import { InlineError } from "@/components/InlineError";
import { MenuButton } from "@/components/MenuButton";
import { a11yHidden } from "@/lib/a11y";
import { useIsLandscape } from "@/lib/device/orientation";
import { Colors, Enamel, Font, FontSize, IconSize, Radius, Spacing, Surface, Type } from "@/lib/theme";

type IconName = React.ComponentProps<typeof Ionicons>["name"];

const LABEL_H = 18;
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
  hint,
  error,
  children,
}: {
  /** Omitted where the heading over the field already says it. */
  label?: string;
  icon: IconName;
  /** The field's rule, stated up front; `error` takes its place. */
  hint?: string;
  error?: string;
  children: ReactNode;
}) {
  const [focused, setFocused] = useState(false);
  return (
    <View style={styles.field}>
      {label !== undefined && <Text style={styles.label}>{label}</Text>}
      <View style={[styles.row, !!error && styles.rowRefused, focused && styles.rowFocused]} {...focusWithin(setFocused)}>
        {children}
        <View style={styles.glyph} pointerEvents="none">
          <Ionicons name={icon} size={IconSize.m} color={Colors.textMuted} {...a11yHidden()} />
        </View>
      </View>
      {error ? <FieldError text={error} /> : hint ? <Text style={styles.hint}>{hint}</Text> : null}
    </View>
  );
}

/** Fields that share one line where the window lies down, so the button under them stays in it. */
export function FormRow({ children }: { children: ReactNode }) {
  const isLandscape = useIsLandscape();
  return (
    <View style={isLandscape ? styles.across : styles.down}>
      {React.Children.map(children, (field) => field && <View style={isLandscape && [styles.share, keyIn(field)]}>{field}</View>)}
    </View>
  );
}

interface FormKeyProps {
  children: ReactNode;
  /** Half a narrow line would break its words, so there it has one of its own. */
  long?: boolean;
}

/** A button of the form in the place of a field, level with the one beside it. */
export const FormKey = ({ children }: FormKeyProps) => children;

const keyIn = (field: ReactNode) => isValidElement<FormKeyProps>(field) && field.type === FormKey && [styles.key, field.props.long && styles.keyLong];

/** Why the server refused the field above it. */
export function FieldError({ text, testID = "field-error" }: { text: string; testID?: string }) {
  return (
    <Text style={styles.error} accessibilityRole="alert" accessibilityLiveRegion="polite" testID={testID}>
      {text}
    </Text>
  );
}

/** The web's focus events bubble: the row rings for the input only, and a trailing control keeps its own browser indicator. */
function focusWithin(set: (focused: boolean) => void) {
  if (Platform.OS !== "web") return null;
  const onFocus = (e: { target: Element }) => set(e.target.tagName === "INPUT" && e.target.matches(":focus-visible"));
  return { onFocus, onBlur: () => set(false) } as object;
}

/**
 * A sentence about what just happened, announced rather than landed on — so
 * it is a live region and never `accessible`, which would make it a leaf
 * with no label of its own to speak.
 */
export function FormNotice({ tone, text }: { tone: "error" | "success"; text: string }) {
  if (tone === "error") return <InlineError message={text} testID="form-error" />;
  return (
    <View style={styles.notice} accessibilityLiveRegion="polite">
      <Ionicons name="checkmark-circle-outline" size={IconSize.s} color={Colors.success} {...a11yHidden()} />
      <Text style={styles.noticeText}>{text}</Text>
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
  size = "sm",
  wide = false,
}: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  /** Shown instead of the label while the action runs; the spoken name stays `label`. */
  busyLabel?: string;
  size?: "xs" | "sm";
  /** As wide as its place, for a label a narrower key would break. */
  wide?: boolean;
}) {
  return (
    <View style={!wide && styles.link}>
      <MenuButton
        label={busyLabel ?? label}
        accessibilityLabel={label}
        onPress={onPress}
        disabled={disabled}
        busy={!!busyLabel}
        variant="ghost"
        size={size}
        fullWidth={wide}
        style={size === "sm" && !wide ? styles.linkKey : undefined}
      />
    </View>
  );
}

/** Less than half, for the gap between two; one left over takes the whole line. */
const TWO_ACROSS = "42%";
const LONG_KEY_W = 170;
/** One step above the touch floor: a form row is typed into, not just tapped. */
const FIELD_H = 52;
const TEXT_INSET = Spacing.wide + IconSize.m + Spacing.snug;

export const fieldStyles = StyleSheet.create({
  input: {
    flex: 1,
    // A web <input> will not shrink below its intrinsic width, which pushes a trailing control out of the row.
    minWidth: 0,
    alignSelf: "stretch",
    paddingLeft: TEXT_INSET,
    paddingRight: Spacing.wide,
    fontFamily: Font.text,
    fontSize: FontSize.md,
    color: Colors.text,
    ...(Platform.OS === "web" ? ({ outlineStyle: "none" } as object) : null),
  },
  body: { ...Type.body, lineHeight: BODY_LINE_H },
});

const styles = StyleSheet.create({
  field: { gap: Spacing.slim },
  across: { flexDirection: "row", flexWrap: "wrap", alignItems: "flex-start", gap: Spacing.cosy },
  down: { gap: Spacing.md },
  key: { alignSelf: "flex-end" },
  keyLong: { minWidth: LONG_KEY_W },
  share: { flexGrow: 1, flexBasis: TWO_ACROSS },
  label: { fontFamily: Font.small, fontSize: FontSize.sm, lineHeight: LABEL_H, color: Enamel.slab.ink, paddingLeft: Spacing.xxs },
  row: {
    flexDirection: "row",
    alignItems: "center",
    ...Surface.sunk,
    borderRadius: Radius.md,
    minHeight: FIELD_H,
  },
  rowFocused: { outlineColor: Colors.focusRing, outlineWidth: 2, outlineStyle: "solid" },
  rowRefused: { outlineColor: Colors.dangerDim, outlineWidth: 1, outlineStyle: "solid" },
  hint: { ...Type.caption, paddingHorizontal: Spacing.xxs },
  error: { ...Type.caption, color: Colors.dangerDim, paddingHorizontal: Spacing.xxs },
  glyph: { position: "absolute", left: Spacing.wide, top: 0, bottom: 0, justifyContent: "center" },
  link: { alignSelf: "center", flexShrink: 1 },
  linkKey: { paddingHorizontal: Spacing.wide },
  notice: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.sm,
    borderRadius: Radius.sm,
    padding: Spacing.cosy,
    backgroundColor: Colors.successMuted,
  },
  noticeText: { fontFamily: Font.text, fontSize: FontSize.sm, flex: 1, color: Colors.success },
});
