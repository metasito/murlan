import React from "react";
import {
  Pressable, Text, StyleSheet, View,
  ViewStyle, ActivityIndicator, GestureResponderEvent,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import Animated from 'react-native-reanimated';
import { useSink } from '@/components/parts/press';
import { Enamel, Font, FontSize, Opacity, Radius, Spacing, TOUCH_TARGET_MIN, Type } from '@/lib/theme';
import { a11yHidden, a11yState, useA11yHint } from "@/lib/a11y";
import { uiFeedback, type TapHaptic } from "@/lib/device/feedback";

type Variant = 'primary' | 'secondary' | 'danger' | 'ghost' | 'ivory';
type Size = 'xs' | 'sm' | 'md' | 'lg';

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
  /** How much larger than on a phone it is drawn. */
  k?: number;
}

/** Which enamel a button is made of. */
const TONE = { primary: 'gold', danger: 'red', secondary: 'slab', ghost: 'slab', ivory: 'ivory' } as const satisfies Record<Variant, string>;
const evenly = ({ face, lip }: { face: string; lip: string }) => [face, face, lip] as const;
/** From its head to its foot, and the light on its upper edge. */
const FACE = {
  slab: [Enamel.slab.lit, Enamel.slab.foot, Enamel.slab.lip],
  ivory: [Enamel.ivory.lit, Enamel.ivory.foot, Enamel.ivory.lit],
  gold: evenly(Enamel.gold),
  red: evenly(Enamel.red),
  off: evenly(Enamel.off),
} as const;
/** How much of a button's foot shows its side, and the light on its upper edge. */
const SIDE = { key: 4, slab: 3 };
const LIP = 1.5;

export function MenuButton({
  label, onPress, variant = 'primary', size = 'md',
  disabled, loading, icon, style, fullWidth = true,
  accessibilityLabel, hint, testID, busy, reason, haptic = "light", k = 1,
}: MenuButtonProps) {
  const isDisabled = !!(disabled || loading);
  const dead = !!disabled && !loading;
  const reasonText = dead ? reason : undefined;
  const hintProps = useA11yHint(reasonText ?? hint);
  const tone = dead ? 'off' : TONE[variant];
  const dark = tone === 'slab';
  const side = (dark ? SIDE.slab : SIDE.key) * k;
  const { sunk, sink } = useSink(side - 1);
  const ink = Enamel[tone].ink;

  const button = (
    <Pressable
      testID={testID}
      onPress={(e) => {
        if (haptic) uiFeedback(haptic);
        onPress(e);
      }}
      onPressIn={sink.onPressIn}
      onPressOut={sink.onPressOut}
      disabled={isDisabled}
      accessibilityLabel={accessibilityLabel ?? label}
      {...hintProps.props}
      {...a11yState({ role: "button", disabled: isDisabled, busy: !!loading || !!busy })}
      style={[styles.shell, fullWidth && styles.fullWidth, loading && styles.loading, style]}
    >
      {hintProps.node}
      <View {...a11yHidden()} style={[styles.body, { backgroundColor: Enamel[tone].side, paddingBottom: side }]}>
        <Animated.View style={[styles.face, sizeStyles[size], fullWidth && styles.filled, k !== 1 && { minHeight: sizeStyles[size].minHeight * k, paddingVertical: sizeStyles[size].paddingVertical * k }, sunk]}>
          <LinearGradient colors={[FACE[tone][0], FACE[tone][1]]} style={[StyleSheet.absoluteFill, styles.lip, { borderTopColor: FACE[tone][2] }]} />
          {loading ? (
            <ActivityIndicator color={ink} />
          ) : (
            <>
              {/* The caller builds the icon, so the hide goes on a wrapper. */}
              {icon ? <View {...a11yHidden()}>{icon}</View> : null}
              <Text {...a11yHidden()} style={[styles.label, !dark && styles.main, labelSizes[size], { color: ink }, k !== 1 && { fontSize: labelSizes[size].fontSize * k }]} numberOfLines={2}>
                {label}
              </Text>
            </>
          )}
        </Animated.View>
      </View>
    </Pressable>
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
  shell: { minHeight: TOUCH_TARGET_MIN, justifyContent: 'center' },
  fullWidth: { width: '100%' },
  body: { borderRadius: Radius.key },
  face: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: Spacing.sm },
  filled: { paddingHorizontal: Spacing.sm },
  lip: { borderRadius: Radius.key, borderTopWidth: LIP },
  // Two lines and a shrink, because the longest label is not English's: sq's
  // "Shkruaj kodin e dhomës" clips against an icon at iPhone SE landscape.
  label: { flexShrink: 1, textAlign: 'center', fontFamily: Font.title },
  /** The gold and the red key speak in the face of `GoldButton`. */
  main: { fontFamily: Font.display },
  loading: { opacity: Opacity.disabled },
  reason: { ...Type.caption, textAlign: 'center', marginTop: Spacing.xxs },
});

const sizeStyles = StyleSheet.create({
  xs: { minHeight: TOUCH_TARGET_MIN, paddingVertical: Spacing.xs, paddingHorizontal: Spacing.cosy },
  sm: { minHeight: TOUCH_TARGET_MIN, paddingVertical: Spacing.snug, paddingHorizontal: Spacing.lg },
  md: { minHeight: 52, paddingVertical: Spacing.snug, paddingHorizontal: Spacing.xl },
  lg: { minHeight: 60, paddingVertical: Spacing.md, paddingHorizontal: Spacing.xl },
});

const labelSizes = StyleSheet.create({
  xs: { fontSize: FontSize.sm },
  sm: { fontSize: FontSize.md },
  md: { fontSize: FontSize.lg },
  lg: { fontSize: FontSize.xl },
});
