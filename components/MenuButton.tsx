import React, { useState } from 'react';
import {
  Pressable, Text, StyleSheet, View,
  ViewStyle, ActivityIndicator, GestureResponderEvent,
} from 'react-native';
import Animated, {
  useAnimatedStyle,
  withTiming,
} from 'react-native-reanimated';
import { Colors, Font, Menu, Spacing, Radius, FontSize, Motion, Shadow, TOUCH_TARGET_MIN, Opacity, Type, PressedFace } from '@/lib/theme';
import { usePrefersReducedMotion } from '@/lib/accessibility';
import { useOwnedValue } from '@/lib/motion';
import { a11yHidden, a11yState, useA11yHint } from "@/lib/a11y";
import { uiFeedback, type TapHaptic } from "@/lib/device/feedback";

type Variant = 'primary' | 'secondary' | 'danger' | 'ghost';
type Size = 'sm' | 'md' | 'lg';

interface MenuButtonProps {
  label: string;
  onPress: (e: GestureResponderEvent) => void;
  variant?: Variant;
  size?: Size;
  disabled?: boolean;
  loading?: boolean;
  icon?: React.ReactNode;
  style?: ViewStyle;
  fullWidth?: boolean;
  accessibilityLabel?: string;
  hint?: string;
  testID?: string;
  /** Working, with the label still shown: `loading` replaces it with a spinner. */
  busy?: boolean;
  /** What a press feels like: a commit says `medium` or `success`; null where the press answers with its outcome's own. */
  haptic?: TapHaptic | null;
  /** Why the button is disabled, shown under it and spoken as its hint while it is. */
  reason?: string;
}

// Whole-pixel travel. The button holds a text label, and React Native
// rasterises text before transforming it, so a fractional offset resamples the
// glyphs. 2px down is the smallest offset that still reads as a press.
const PRESS_TRAVEL = 2;
/** How much of a solid button's foot shows its side, and the light on its upper edge. */
const SIDE = 4;
const LIP = 1.5;

export function MenuButton({
  label, onPress, variant = 'primary', size = 'md',
  disabled, loading, icon, style, fullWidth = true,
  accessibilityLabel, hint, testID, busy, reason, haptic = "light",
}: MenuButtonProps) {
  const isDisabled = !!(disabled || loading);
  const dead = !!disabled && !loading;
  const reasonText = dead ? reason : undefined;
  const reduceMotion = usePrefersReducedMotion();
  const [pressed, setPressed] = useState(false);
  const hintProps = useA11yHint(reasonText ?? hint);
  const press = useOwnedValue(0);

  const setPress = (down: boolean) => {
    if (isDisabled) return;
    setPressed(down);
    press.set(reduceMotion ? (down ? 1 : 0) : withTiming(down ? 1 : 0, { duration: Motion.duration.tap }));
  };

  const animStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: press.value * PRESS_TRAVEL }],
  }));

  const button = (
    <Animated.View
      style={[styles.shell, !dead && shellShadows[variant], fullWidth && styles.fullWidth, loading && styles.loading, animStyle]}
    >
      <Pressable
        testID={testID}
        onPress={(e) => {
          if (haptic) uiFeedback(haptic);
          onPress(e);
        }}
        onPressIn={() => setPress(true)}
        onPressOut={() => setPress(false)}
        disabled={isDisabled}
        hitSlop={Spacing.xs}
        accessibilityLabel={accessibilityLabel ?? label}
        {...hintProps.props}
        {...a11yState({ role: "button", disabled: isDisabled, busy: !!loading || !!busy })}
        style={[
          styles.base,
          styles[variant],
          dead && variant !== 'ghost' && styles.dead,
          variant === 'ghost' ? styles.ghostSize : sizeStyles[size],
          fullWidth && styles.fullWidth,
          pressed && !isDisabled && (variant === 'secondary' || variant === 'ghost') && PressedFace[variant],
          style,
        ]}
      >
        {hintProps.node}
        {(variant === 'primary' || variant === 'danger') && !dead && (
          <View pointerEvents="none" style={[styles.moulded, faceStyles[variant]]} {...a11yHidden()} />
        )}
        {loading ? (
          <ActivityIndicator color={variant === 'primary' ? Colors.actionInk : Colors.controlInk} />
        ) : (
          <>
            {/* The caller builds the icon, so the hide goes on a wrapper. */}
            {icon ? <View {...a11yHidden()}>{icon}</View> : null}
            <Text
              {...a11yHidden()}
              style={[styles.label, labelStyles[variant], dead && styles.deadLabel, variant !== 'ghost' && sizeLabelStyles[size]]}
              numberOfLines={2}
            >
              {label}
            </Text>
          </>
        )}
      </Pressable>
    </Animated.View>
  );
  if (!reasonText) return button;
  return (
    <View style={fullWidth && styles.fullWidth}>
      {button}
      <Text style={styles.reason} {...a11yHidden()}>{reasonText}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  base: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.sm,
    borderRadius: Radius.key,
    overflow: 'hidden',
  },
  // iOS reads `overflow: hidden` as masksToBounds, and a masked layer casts no shadow.
  shell: { borderRadius: Radius.key, marginVertical: Spacing.xs },
  fullWidth: { width: '100%' },
  // Two lines and a shrink, because the longest label is not English's: sq's
  // "Shkruaj kodin e dhomës" clips against an icon at iPhone SE landscape.
  label: { flexShrink: 1, textAlign: 'center' },
  moulded: { ...StyleSheet.absoluteFill, borderRadius: Radius.key, borderTopWidth: LIP },

  // The clear border keeps the face, and the label with it, clear of the side painted under them.
  primary: { backgroundColor: Colors.actionSide, borderBottomWidth: SIDE, borderBottomColor: 'transparent' },
  secondary: { backgroundColor: 'transparent', borderWidth: 1.5, borderColor: Colors.controlOutline },
  danger: { backgroundColor: Colors.dangerSide, borderBottomWidth: SIDE, borderBottomColor: 'transparent' },
  ghost: { backgroundColor: 'transparent' },
  ghostSize: { minHeight: TOUCH_TARGET_MIN, paddingVertical: Spacing.sm, paddingHorizontal: Spacing.md },

  loading: { opacity: Opacity.disabled },
  // A flat, hairlined plate with muted ink: dimming the variant's own fill turns gold into olive.
  dead: { backgroundColor: Menu.well, borderWidth: 1, borderColor: Menu.wellEdge },
  deadLabel: { color: Colors.textMuted },
  reason: { ...Type.caption, textAlign: 'center', marginTop: Spacing.xxs },
});

// A text link casts nothing: on the web a shadow on a transparent box draws the box's outline.
const shellShadows = StyleSheet.create({
  primary: Shadow.button,
  secondary: Shadow.dark,
  danger: Shadow.dark,
  ghost: {},
});

const faceStyles = StyleSheet.create({
  primary: { backgroundColor: Colors.action, borderTopColor: Colors.actionLit },
  danger: { backgroundColor: Colors.danger, borderTopColor: Colors.dangerDim },
});

const sizeStyles = StyleSheet.create({
  sm: { minHeight: TOUCH_TARGET_MIN, paddingVertical: Spacing.sm, paddingHorizontal: Spacing.lg },
  md: { minHeight: 52, paddingVertical: Spacing.md, paddingHorizontal: Spacing.xl },
  lg: { minHeight: 60, paddingVertical: Spacing.lg, paddingHorizontal: Spacing.xl },
});

const sizeLabelStyles = StyleSheet.create({
  sm: { fontSize: FontSize.md },
  md: { fontSize: FontSize.lg },
  lg: { fontSize: FontSize.xl },
});

const labelStyles = StyleSheet.create({
  primary: { color: Colors.actionInk, fontFamily: Font.title },
  secondary: { color: Colors.controlInk, fontFamily: Font.name },
  danger: { color: Colors.dangerInk, fontFamily: Font.title },
  ghost: { color: Colors.accentText, fontFamily: Font.small, fontSize: FontSize.md },
});

