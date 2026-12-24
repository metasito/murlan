import React from 'react';
import type { StyleProp, ViewStyle } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { useRoomMode } from '@/components/roomMode';
import { Menu, withAlpha } from '@/lib/theme';
import { a11yHidden } from '@/lib/a11y';

/** Fades scrolled content into the foot of the room it stands in. */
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
  const foot = Menu.foot[useRoomMode()];
  return (
    <LinearGradient
      testID={testID}
      colors={[withAlpha(foot, 0), foot, foot]}
      locations={[0, solidFrom, 1]}
      style={style}
      pointerEvents="none"
      {...a11yHidden()}
    />
  );
}
