import React from 'react';
import type { StyleProp, ViewStyle } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Colors } from '@/lib/theme';
import { a11yHidden } from '@/lib/a11y';

const FADE = [Colors.backdropFootClear, Colors.backdropFoot, Colors.backdropFoot] as const;

/** Fades scrolled content into the foot of `MenuLayout`'s backdrop, whose bottom colour is `backdropFoot`. */
export function BackdropFade({
  testID,
  style,
  solidFrom = 1,
}: {
  testID?: string;
  style: StyleProp<ViewStyle>;
  /** How far down, 0 to 1, it stops letting content through. */
  solidFrom?: number;
}) {
  return (
    <LinearGradient
      testID={testID}
      colors={FADE}
      locations={[0, solidFrom, 1]}
      style={style}
      pointerEvents="none"
      {...a11yHidden()}
    />
  );
}
