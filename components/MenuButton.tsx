import React, { useState } from 'react';
import {
  Pressable, Text, StyleSheet, View,
  ViewStyle, ActivityIndicator, GestureResponderEvent,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import Animated, {
  useAnimatedStyle,
  withTiming,
} from 'react-native-reanimated';
import { Colors, Font, Spacing, Radius, FontSize, Gradient, Motion, Shadow, TopEdgeLight, TOUCH_TARGET_MIN, Opacity, Type } from '@/lib/theme';
import { usePrefersReducedMotion } from '@/lib/accessibility';
import { useOwnedValue } from '@/lib/motion';
import { a11yHidden, a11yState, useA11yHint } from "@/lib/a11y";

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
  /** Why the button is disabled, shown under it and spoken as its hint while it is. */
  reason?: string;
}

// Whole-pixel travel. The button holds a text label, and React Native
// rasterises text before transforming it, so a fractional offset resamples the
// glyphs. 2px down is the smallest offset that still reads as a press.
const PRESS_TRAVEL = 2;

export function MenuButton({
  label, onPress, variant = 'primary', size = 'md',
  disabled, loading, icon, style, fullWidth = true,
  accessibilityLabel, hint, testID, busy, reason,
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
        onPress={onPress}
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
          pressed && !isDisabled && pressedStyles[variant],
          style,
        ]}
      >
        {hintProps.node}
        {variant === 'primary' && !dead && (
          <LinearGradient
            colors={pressed ? PRIMARY_GRADIENT_PRESSED : PRIMARY_GRADIENT}
            start={{ x: 0, y: 0 }}
            end={{ x: 0.35, y: 1 }}
            style={StyleSheet.absoluteFill}
            {...a11yHidden()}
          />
        )}
        {variant !== 'ghost' && !dead && <View pointerEvents="none" style={styles.topHighlight} {...a11yHidden()} />}
        {loading ? (
          <ActivityIndicator color={variant === 'primary' ? Colors.bg : Colors.gold} />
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

// A solid gold pill reads as a flat swatch. Raking the light across it — bright
// at the top-left corner, dropping to goldDark at the bottom-right — is what
// makes it read as a struck metal surface instead.
const PRIMARY_GRADIENT = Gradient.menuButton;
export const PRIMARY_GRADIENT_PRESSED = [Colors.gold, Colors.goldDark, Colors.goldDim] as const;

const styles = StyleSheet.create({
  base: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.sm,
    borderRadius: Radius.full,
    overflow: 'hidden',
  },
  // iOS reads `overflow: hidden` as masksToBounds, and a masked layer casts no shadow.
  shell: { borderRadius: Radius.full, marginVertical: Spacing.xs },
  fullWidth: { width: '100%' },
  // Two lines and a shrink, because the longest label is not English's: sq's
  // "Shkruaj kodin e dhomës" clips against an icon at iPhone SE landscape.
  label: { flexShrink: 1, textAlign: 'center' },
  topHighlight: TopEdgeLight,

  primary: { backgroundColor: Colors.gold },
  secondary: { backgroundColor: 'transparent', borderWidth: 1.5, borderColor: Colors.gold },
  danger: { backgroundColor: Colors.danger },
  ghost: { backgroundColor: 'transparent' },
  ghostSize: { minHeight: TOUCH_TARGET_MIN, paddingVertical: Spacing.sm, paddingHorizontal: Spacing.md },

  loading: { opacity: Opacity.disabled },
  // A flat, hairlined plate with muted ink: dimming the variant's own fill turns gold into olive.
  dead: { backgroundColor: Colors.bgSurface, borderWidth: 1, borderColor: Colors.border },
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
  primary: { color: Colors.bg, fontFamily: Font.rajdhaniBold },
  secondary: { color: Colors.gold, fontFamily: Font.rajdhaniSemiBold },
  danger: { color: Colors.white, fontFamily: Font.rajdhaniBold },
  ghost: { color: Colors.gold, fontFamily: Font.interSemiBold, fontSize: FontSize.md },
});

// Real pressed states — distinct from `disabled`, applied only while the
// finger is down and the button is interactive.
export const pressedStyles = StyleSheet.create({
  primary: { backgroundColor: Colors.goldDark },
  secondary: { backgroundColor: Colors.goldMuted, borderColor: Colors.goldLight },
  danger: { backgroundColor: Colors.dangerDim },
  ghost: { backgroundColor: Colors.goldGhost },
});
