import React, { useState } from "react";
import {
  Text, StyleSheet, View,
  ViewStyle, ActivityIndicator, GestureResponderEvent,
} from 'react-native';
import { Pressable } from "@/components/parts/Pressable";
import { Gradient } from "@/components/parts/Gradient";
import Animated from 'react-native-reanimated';
import { keyStep, picturedStep } from '@/components/nameFit';
import { KeyFace, SIDE as KEY_SIDE } from '@/components/parts/GoldButton';
import { IS_KEY } from '@/components/parts/keyInput';
import { useSink } from '@/components/parts/press';
import { useFontScale } from '@/lib/device/orientation';
import { Enamel, Font, FontSize, IconSize, Opacity, Radius, Spacing, TEXT_FIT_MIN_SCALE, TOUCH_TARGET_MIN, Type } from '@/lib/theme';
import { a11yHidden, a11yState, useA11yHint } from "@/lib/a11y";
import { uiFeedback, type TapHaptic } from "@/lib/device/feedback";

/** `warning` leads to a question whose own key is the `danger`. */
type Variant = 'primary' | 'secondary' | 'danger' | 'warning' | 'ghost' | 'ivory';
/** `md` on a page, `sm` in a dialog and beside a line of words. */
type Size = 'sm' | 'md';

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
const TONE = { primary: 'gold', danger: 'red', warning: 'redOff', secondary: 'slab', ghost: 'slab', ivory: 'ivory' } as const satisfies Record<Variant, string>;
/** The enamels that shade from head to foot, with the light on their upper edge; the plain ones are `KeyFace`'s. */
const SHADED = {
  slab: [Enamel.slab.lit, Enamel.slab.foot, Enamel.slab.lip],
  ivory: [Enamel.ivory.lit, Enamel.ivory.foot, Enamel.ivory.lit],
} as const;
/** The light on a shaded key's upper edge. */
const LIP = 1.5;
const LEADING = 1.3;
/** The picture is set in the line, so it stays against its words where they go over two. */
const PICTURE_GAP = "\u00a0\u00a0";
const KEY = { sm: { h: 48, words: FontSize.lg }, md: { h: 56, words: FontSize.xl } };
const PAD = { full: Spacing.sm, own: Spacing.lg };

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
  const side = KEY_SIDE * k;
  const { sunk, sink } = useSink(side - 1);
  const ink = Enamel[tone].ink;
  const [w, setW] = useState(0);
  const text = useFontScale();
  const { h, words: full } = KEY[size];
  const pad = (fullWidth ? PAD.full : PAD.own) * k;
  const words = w > 0 && fullWidth ? (icon ? picturedStep : keyStep)(label, (w - 2 * pad - (icon ? IconSize.m + Spacing.sm : 0)) / (text * k), full) : full;
  const shaded = tone === 'slab' || tone === 'ivory';
  // Only the words have a height, and the enamel is laid behind them at whatever the key's row makes it: a face that grew to fill
  // its key took all the height there was on a phone, whose layout lets what grows have it while the key is still being measured.
  const face = (
    <View style={[styles.face, { minHeight: h * k - side, paddingHorizontal: pad }]}>
      {loading ? (
        <ActivityIndicator color={ink} />
      ) : (
        <Text {...a11yHidden()} style={[styles.label, { fontSize: words * k, lineHeight: Math.ceil(words * k * LEADING), color: ink }]} numberOfLines={2} adjustsFontSizeToFit minimumFontScale={TEXT_FIT_MIN_SCALE}>
          {icon}
          {icon ? PICTURE_GAP : null}
          {label}
        </Text>
      )}
    </View>
  );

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
      {...IS_KEY}
      style={[styles.shell, fullWidth && styles.fullWidth, loading && styles.loading, style]}
    >
      {hintProps.node}
      <View {...a11yHidden()} style={StyleSheet.absoluteFill}>
        {shaded ? (
          <View style={[styles.fill, { borderRadius: Radius.key * k, backgroundColor: Enamel[tone].side, paddingBottom: side }]}>
            <Animated.View style={[styles.fill, sunk]}>
              <Gradient colors={[SHADED[tone][0], SHADED[tone][1]]} style={[StyleSheet.absoluteFill, { borderRadius: Radius.key * k, borderTopWidth: LIP * k, borderTopColor: SHADED[tone][2] }]} />
            </Animated.View>
          </View>
        ) : (
          <KeyFace tone={tone} k={k} sunk={sunk} style={styles.fill} />
        )}
      </View>
      <Animated.View {...a11yHidden()} style={[{ paddingBottom: side }, !shaded && [styles.lipped, { borderTopWidth: LIP * k, paddingHorizontal: side }], sunk]} onLayout={(e) => setW(e.nativeEvent.layout.width)}>{face}</Animated.View>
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
  fill: { flex: 1 },
  /** The room of the face's own edge, as an edge: a browser draws one in whole pixels, and leaves a padding as it is. */
  lipped: { borderTopColor: 'transparent' },
  fullWidth: { width: '100%' },
  face: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center' },
  // Two lines and a shrink, because the longest label is not English's: sq's
  // "Shkruaj kodin e dhomës" clips against an icon at iPhone SE landscape.
  label: { flexShrink: 1, textAlign: 'center', fontFamily: Font.display },
  loading: { opacity: Opacity.disabled },
  reason: { ...Type.body, textAlign: 'center', marginTop: Spacing.xxs },
});
