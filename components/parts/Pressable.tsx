import { useState, type ComponentProps, type ReactNode } from "react";
import { Pressable as NativePressable, type GestureResponderEvent, type Insets } from "react-native";

/** How far React Native lets a finger stray off a pressable, in points: Pressability.js's own. */
const STRAY = { top: 20, left: 20, right: 20, bottom: 30 };

/**
 * React Native's own, for a view that moves. Reanimated moves one without telling the shadow tree (package.json's
 * `*_SYNCHRONOUSLY_UPDATE_UI_PROPS`), and Pressability measures it there: a finger that stirs on a view drawn elsewhere has
 * "left" it, and the press is dropped. A press that lands outside what is measured widens the box as far as the finger.
 */
export function Pressable({ onPressIn, ...props }: ComponentProps<typeof NativePressable>): ReactNode {
  const [reach, setReach] = useState<Insets>();
  const begins = (e: GestureResponderEvent) => {
    const view = e?.currentTarget;
    if (typeof view === "object") {
      const { pageX, pageY } = e.nativeEvent;
      view?.measure?.((_x, _y, w, h, left, top) => {
        const off = {
          top: Math.max(0, top - pageY),
          left: Math.max(0, left - pageX),
          right: Math.max(0, pageX - left - w),
          bottom: Math.max(0, pageY - top - h),
        };
        const moved = off.top + off.left + off.right + off.bottom > 0;
        setReach(moved ? { top: STRAY.top + off.top, left: STRAY.left + off.left, right: STRAY.right + off.right, bottom: STRAY.bottom + off.bottom } : undefined);
      });
    }
    onPressIn?.(e);
  };
  return <NativePressable {...props} pressRetentionOffset={reach} onPressIn={begins} />;
}
