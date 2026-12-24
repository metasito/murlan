import { useEffect } from "react";
import { cancelAnimation, Easing, useAnimatedStyle, useSharedValue, withTiming, type SharedValue } from "react-native-reanimated";
import { SLIDE_DURATION, TOP_GAP } from "@/components/NotificationBanner";
import { useBannerBottom } from "@/context/NotificationContext";
import { usePrefersReducedMotion } from "@/lib/accessibility";
import { useOrientedWindow } from "@/lib/device/orientation";

/**
 * How far a visible banner reaches under `top`, eased on the banner's own step: a banner floats over
 * the navigator, so nothing under it is told it is there.
 *
 * Starts settled: a screen mounted while a banner is already up has nothing to animate, and sliding its
 * content down on arrival would be a second movement nobody asked for.
 */
function useReserved(top: number): SharedValue<number> {
  const bannerBottom = useBannerBottom();
  const target = Math.max(0, bannerBottom + TOP_GAP - top);
  const reserved = useSharedValue(target);
  const duration = usePrefersReducedMotion() ? 0 : SLIDE_DURATION;
  useEffect(() => {
    reserved.value = withTiming(target, { duration, easing: Easing.out(Easing.cubic) });
    // A screen left mid-slide otherwise keeps ticking on the UI thread against a shared value whose view is already gone.
    return () => cancelAnimation(reserved);
  }, [target, duration, reserved]);
  return reserved;
}

/**
 * For a screen that flows: `paddingTop` from `base` to clear of a banner.
 *
 * The base is inside the worklet rather than in a static style underneath it: a padding written from the UI
 * thread wins over the one React rendered, so a static `paddingTop` sibling would be whatever the first frame
 * overwrites. A layout transition is not the answer: reanimated implements one on web as a FLIP, scaling the
 * whole subtree for its duration.
 */
export function useBannerPadTop(base: number) {
  const reserved = useReserved(base);
  return useAnimatedStyle(() => ({ paddingTop: base + reserved.value }));
}

/** For a screen whose things have places, the first of them at `top`: all of them step back together onto the window's foot, and none is laid out again. */
export function useClearOfBanner(top: number) {
  const { height } = useOrientedWindow();
  const reserved = useReserved(top);
  return useAnimatedStyle(() => {
    const scale = 1 - reserved.value / (height - top);
    return { transform: [{ translateY: (height * (1 - scale)) / 2 }, { scale }] };
  });
}
