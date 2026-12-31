import React, { createContext, type ReactNode, type Ref, use, useEffect, useState } from "react";
import { View, Text, StyleSheet, Platform, type TextInputInstance, type TextInputProps } from "react-native";
import { TextInput } from "@/components/parts/TextInput";
import { Pressable } from "@/components/parts/Pressable";
import Ionicons from "@expo/vector-icons/Ionicons";
import Animated, { ReduceMotion, useAnimatedStyle, withTiming } from "react-native-reanimated";
import { fitSize, nameWidth } from "@/components/nameFit";
import { notePlace } from "@/components/parts/press";
import { useShake } from "@/components/parts/useShake";
import { useOnSlab } from "@/components/Panel";
import { a11yHidden, a11yState } from "@/lib/a11y";
import { usePrefersReducedMotion } from "@/lib/accessibility";
import { useFontScale } from "@/lib/device/orientation";
import { useOwnedValue } from "@/lib/motion";
import { uiFeedback } from "@/lib/device/feedback";
import { Colors, Enamel, EnamelEdge, Font, FontSize, IconSize, Menu, Motion, pressDim, Radius, Spacing, Surface, TOUCH_TARGET_MIN, Type, TEXT_FIT_MIN_SCALE } from "@/lib/theme";
import { evenly } from "@/lib/evenly";

type IconName = React.ComponentProps<typeof Ionicons>["name"];

const LABEL_H = 18;
/** What the field under it is called, for the input to say in its own middle while it is empty. */
const Label = createContext<string | undefined>(undefined);

/** How the fields of one form are laid: so tall, `inside` with what is to be said about each in its own far half, so that nothing moves as it comes. */
export interface FieldLay {
  tall?: number;
  inside?: boolean;
  /** Another field stands in front of it: what is said about it is said there. */
  away?: boolean;
  /** What is said in it has all of the row that its name and the control at its end leave before it breaks. */
  spares?: boolean;
  onTyping?: () => void;
}
const Lay = createContext<FieldLay>({});
export const FieldsLaid = Lay.Provider;

/** A field's rule, and whether what is typed keeps it already. */
export interface Rule {
  text: string;
  kept?: boolean;
}

/**
 * The labelled input row every account screen is built out of. `children` is
 * the field itself rather than a set of input props, because a row can
 * carry more than the input — a reveal-password toggle, an `useA11yHint`
 * node — and those sit inside the same bordered box.
 *
 * The field itself is a `FieldInput`, or without a label a `TextInput` in `fieldStyles.input`: the input
 * is the row's whole box, glyph column and edges included, so a tap anywhere on the row lands in it. A trailing control after it overlaps its right padding.
 */
export function FormField({
  label,
  icon,
  hint,
  error,
  refused: marked,
  errorTestID,
  rule,
  end,
  children,
}: {
  /** Omitted where the heading over the field already says it. */
  label?: string;
  icon: IconName;
  /** The field's rule, stated up front; `error` takes its place. */
  hint?: string;
  /** Empty: marked, and the sentence stands under another. */
  error?: string;
  /** The same, where the page itself says why. */
  refused?: string;
  errorTestID?: string;
  /** Shown until a refusal takes its place; the input says it to a reader itself. */
  rule?: Rule;
  /** A control at the row's far end. */
  end?: ReactNode;
  children: ReactNode;
}) {
  const [focused, setFocused] = useState(false);
  const { tall, inside = false, away = false, spares = false } = use(Lay);
  const refused = marked ?? error;
  const text = useFontScale();
  const no = useShake(refused);
  return (
    <View style={styles.field}>
      <Animated.View testID="field-row" style={[styles.row, { minHeight: label ? fieldH(text, tall) : FIELD_H }, focused && styles.rowFocused, no]} {...focusWithin(setFocused)}>
        <Label value={label}>{children}</Label>
        {inside && !away && (error ? <FieldError inside text={error} testID={errorTestID} /> : rule && <RuleLine inside spares={spares} ends={end !== undefined} {...rule} />)}
        {end}
        <View style={styles.glyph} pointerEvents="none">
          <Ionicons name={icon} size={IconSize.m} color={Colors.textMuted} {...a11yHidden()} />
        </View>
        {refused !== undefined ? <View testID="field-refused" pointerEvents="none" style={[StyleSheet.absoluteFill, styles.refused]} /> : null}
      </Animated.View>
      {inside ? null : error ? <FieldError text={error} testID={errorTestID} /> : rule ? <RuleLine {...rule} /> : hint ? <Text style={styles.hint}>{hint}</Text> : null}
    </View>
  );
}

/** The input of a labelled field: its label stands where the words will, and goes over them once there are any or it is typed in. */
export function FieldInput({ value, placeholder, style, ref, onFocus, onBlur, ...input }: Omit<TextInputProps, "value"> & { value: string; ref?: Ref<TextInputInstance> }) {
  const label = use(Label);
  const { tall, inside, away, spares, onTyping } = use(Lay);
  const [named, setNamed] = useState(0);
  const reduceMotion = usePrefersReducedMotion();
  const text = useFontScale();
  const [typing, setTyping] = useState(false);
  const over = typing || value !== "";
  const up = useOwnedValue(over ? 1 : 0);
  useEffect(() => {
    const to = over ? 1 : 0;
    if (up.get() !== to) up.set(reduceMotion ? to : withTiming(to, { duration: Motion.duration.tap, reduceMotion: ReduceMotion.Never }));
  }, [over, reduceMotion, up]);
  const down = (fieldH(text, tall) - LABEL_H * text) / 2 - LABEL_TOP;
  const moved = useAnimatedStyle(() => {
    const at = up.get();
    return { transform: [{ translateY: (1 - at) * down }, ...evenly(1 + (1 - at) * (AT_REST - 1))] };
  });
  return (
    <>
      <TextInput
        placeholderTextColor={Colors.textMuted}
        {...input}
        ref={ref}
        value={value}
        placeholder={typing ? placeholder : undefined}
        style={[fieldStyles.input, { paddingTop: wordsTop(text) }, inside && !away && label !== undefined && { minWidth: TEXT_INSET + ((spares && named) || nameWidth(label, FontSize.sm) * text) * (over ? 1 : AT_REST) + Spacing.sm }, style]}
        onFocus={(e) => {
          setTyping(true);
          onTyping?.();
          onFocus?.(e);
        }}
        onBlur={(e) => {
          setTyping(false);
          onBlur?.(e);
        }}
      />
      <Animated.View testID="field-label" onLayout={spares ? (e) => setNamed(e.nativeEvent.layout.width) : undefined} style={[styles.label, moved]} {...a11yHidden()}>
        <Text style={styles.labelWords} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={TEXT_FIT_MIN_SCALE}>{label}</Text>
      </Animated.View>
    </>
  );
}

/** An address is set smaller before any of it goes out of sight; past that its end stands there, until it is typed in. */
export function EmailInput({ value, style, ref, ...input }: Omit<TextInputProps, "value"> & { value: string; ref?: Ref<TextInputInstance> }) {
  const [w, setW] = useState(0);
  const [typing, setTyping] = useState(false);
  const text = useFontScale();
  const room = (w - TEXT_INSET - Spacing.wide) / text;
  const size = typing || w === 0 ? EMAIL.full : fitSize(value.length, room, EMAIL);
  const cut = !typing && w > 0 && value.length * EMAIL.letter * size > room;
  return (
    <>
      <FieldInput
        autoCapitalize="none"
        autoCorrect={false}
        spellCheck={false}
        keyboardType="email-address"
        {...input}
        ref={ref}
        value={value}
        style={[{ fontSize: size }, cut && styles.under]}
        onLayout={(e) => setW(e.nativeEvent.layout.width)}
        onFocus={(e) => {
          setTyping(true);
          input.onFocus?.(e);
        }}
        onBlur={(e) => {
          setTyping(false);
          input.onBlur?.(e);
        }}
      />
      {cut && (
        <View pointerEvents="none" style={[styles.end, { top: LABEL_TOP + LABEL_H * text }]} {...a11yHidden()}>
          <Text style={[styles.endWords, { fontSize: size }]}>{value}</Text>
        </View>
      )}
    </>
  );
}

/** Why the server refused the field above it, or the one it stands `inside`. */
export function FieldError({ text, testID = "field-error", inside = false }: { text: string; testID?: string; inside?: boolean }) {
  const onSlab = useOnSlab();
  if (inside) {
    return (
      <View style={styles.told}>
        <Ionicons name="alert-circle-outline" size={IconSize.m} color={Enamel.redOff.ink} {...a11yHidden()} />
        <Text style={[styles.toldWords, styles.toldRefused]} accessibilityRole="alert" accessibilityLiveRegion="polite" testID={testID}>
          {text}
        </Text>
      </View>
    );
  }
  return (
    <Text style={[styles.error, !onSlab && styles.onWall]} accessibilityRole="alert" accessibilityLiveRegion="polite" testID={testID}>
      {text}
    </Text>
  );
}

/** What the field asks for, which turns green as soon as it has it. */
export function RuleLine({ text, kept = false, inside = false, spares = false, ends = false }: Rule & { inside?: boolean; spares?: boolean; /** A control stands after it. */ ends?: boolean }) {
  return (
    <View style={inside ? [styles.told, spares && styles.toldSpares] : styles.ruled} testID={kept ? "rule-kept" : "rule"}>
      {kept && <Ionicons name="checkmark-outline" size={IconSize.m} color={Colors.onlineDot} {...a11yHidden()} />}
      <Text style={[styles.toldWords, !inside && styles.onWall, kept && styles.toldKept]} {...a11yHidden()}>{text}</Text>
      {spares && <View style={[styles.spared, ends && styles.sparedLast]} />}
    </View>
  );
}

/** The web's focus events bubble: the row rings for the input only, and a trailing control keeps its own browser indicator. */
function focusWithin(set: (focused: boolean) => void) {
  if (Platform.OS !== "web") return null;
  const onFocus = (e: { target: Element }) => set(e.target.tagName === "INPUT" && e.target.matches(":focus-visible"));
  return { onFocus, onBlur: () => set(false) } as object;
}

/**
 * The quiet way out of a form: a detour (forgot password, already have a
 * code), never the form's own action, which is the gold key over it.
 */
export function FormLink({ label, onPress, disabled = false, busyLabel }: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  /** Shown instead of the label while the action runs; the spoken name stays `label`. */
  busyLabel?: string;
}) {
  return (
    <Pressable
      onPressIn={notePlace}
      onPress={() => {
        uiFeedback("light");
        onPress();
      }}
      disabled={disabled}
      accessibilityLabel={label}
      {...a11yState({ role: "button", disabled, busy: !!busyLabel })}
      style={pressDim(styles.link)}
    >
      <Text style={styles.linkWords} {...a11yHidden()}>{busyLabel ?? label}</Text>
    </Pressable>
  );
}

/** One step above the touch floor: a form row is typed into, not just tapped. */
const FIELD_H = 52;
const TYPED_LEADING = 1.3;
const LABEL_TOP = 5;
/** As high as the label over a line of what is typed, both as large as the player's text. */
export const fieldH = (text: number, tall = FIELD_H) => tall + Math.max(0, text - 1) * (LABEL_H + FontSize.md * TYPED_LEADING);
const wordsTop = (text: number) => LABEL_TOP + LABEL_H * text - Spacing.xs;
/** How much larger the label is in the empty field, as large as what is typed there. */
const AT_REST = FontSize.md / FontSize.sm;
const TEXT_INSET = Spacing.wide + IconSize.m + Spacing.snug;

/** What is said in a field: most of it, for three lines of what refuses it are as tall as it is. */
const TOLD_MOST = "56%";
const TOLD_LINE = 18;

/** Of the field, so that the label larger still ends in it. */
const LABEL_MOST = "68%";

/** A letter of an address is about this much of its size wide. */
const EMAIL = { letter: 0.56, least: 13, full: FontSize.md };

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
});

const styles = StyleSheet.create({
  field: { gap: Spacing.slim },
  label: { position: "absolute", left: TEXT_INSET, top: LABEL_TOP, maxWidth: LABEL_MOST, pointerEvents: "none", transformOrigin: "left center" },
  labelWords: { fontFamily: Font.small, fontSize: FontSize.sm, lineHeight: LABEL_H, color: Colors.textMuted },
  row: {
    flexDirection: "row",
    alignItems: "center",
    ...Surface.sunk,
    borderRadius: Radius.md,
  },
  rowFocused: { outlineColor: Colors.focusRing, outlineWidth: 2, outlineStyle: "solid" },
  refused: { borderRadius: Radius.md, boxShadow: EnamelEdge.refused },
  under: { color: "transparent" },
  end: { position: "absolute", left: TEXT_INSET, right: Spacing.wide, bottom: Spacing.xs, overflow: "hidden", justifyContent: "center" },
  // Wider than any address, so that it never breaks, and held at its end.
  endWords: { position: "absolute", right: 0, width: 2000, textAlign: "right", fontFamily: Font.text, color: Colors.text },
  hint: { ...Type.body, color: Menu.line, paddingHorizontal: Spacing.xxs },
  error: { ...Type.body, color: Colors.dangerDim, paddingHorizontal: Spacing.xxs },
  onWall: { color: Menu.words },
  told: { flexShrink: 1, maxWidth: TOLD_MOST, flexDirection: "row", alignItems: "center", gap: Spacing.xs, paddingRight: Spacing.cosy },
  toldSpares: { paddingRight: 0, maxWidth: "100%" },
  spared: { width: Spacing.cosy - Spacing.xs, flexShrink: 0 },
  /** All of it gives way before any of the words do: a hundredth of a point off those breaks them. */
  sparedLast: { flexShrink: 1_000_000 },
  toldWords: { flexShrink: 1, fontFamily: Font.text, fontSize: FontSize.sm, lineHeight: TOLD_LINE, color: Enamel.track.ink },
  toldRefused: { color: Enamel.redOff.ink },
  toldKept: { color: Colors.onlineDot },
  ruled: { flexDirection: "row", alignItems: "center", gap: Spacing.xs, paddingHorizontal: Spacing.xxs },
  glyph: { position: "absolute", left: Spacing.wide, top: 0, bottom: 0, justifyContent: "center" },
  link: { minHeight: TOUCH_TARGET_MIN, minWidth: TOUCH_TARGET_MIN, alignSelf: "center", justifyContent: "center", paddingHorizontal: Spacing.sm },
  linkWords: { fontFamily: Font.title, fontSize: FontSize.md, textAlign: "center", textDecorationLine: "underline", color: Menu.words },
});
