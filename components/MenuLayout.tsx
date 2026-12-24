import React from 'react';
import {
  View, ScrollView, StyleSheet, ViewStyle, KeyboardAvoidingView, type ScrollViewInstance,
} from 'react-native';
import Animated, {
  cancelAnimation, Easing, useAnimatedStyle, useSharedValue, withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useOwnedValue } from '@/lib/motion';
import { Colors, Motion } from '@/lib/theme';
import { comesFromARoom } from '@/components/HomeBackdrop';
import { keyboardBehavior } from '@/lib/device/keyboard';
import { usePrefersReducedMotion } from '@/lib/accessibility';
import { useBannerBottom } from '@/context/NotificationContext';
import { BackdropFade } from '@/components/BackdropFade';
import type { HomeMode } from '@/components/homeMenuModel';
import { RoomBackdrop } from '@/components/RoomBackdrop';
import { NEUTRAL_ROOM, RoomModeProvider } from '@/components/roomMode';
import { useIsLandscape } from '@/lib/device/orientation';
import { SLIDE_DURATION, TOP_GAP } from '@/components/NotificationBanner';
import { useMoreBelow } from '@/components/useMoreBelow';

const CONTENT_H_PAD = 20;
/** The side margin home and the table keep, on a window lying down. */
export const WIDE_MARGIN = 46;
/** Where the way back stands in every room, on a window lying down. */
const WIDE_TOP = 16;
// Tall enough to read as the page continuing rather than as a shadow, short
// enough not to wash out the last line of content.
const MORE_BELOW_H = 56;
// The app is served as a web bundle, so a 1920-wide browser is a real viewport
// and an uncapped menu row puts its two ends a metre apart. This is what the
// widest phone lying down has between its margins.
export const MENU_MAX_W = 840;

/**
 * A style whose `paddingTop` is `base + target`, reached over `duration` rather
 * than in a single frame.
 *
 * The base is inside the worklet rather than in a static style underneath it:
 * a padding written from the UI thread wins over the one React rendered, so a
 * static `paddingTop` sibling would be whatever the first frame overwrites.
 *
 * A layout transition is not the answer here — reanimated implements one on web
 * as a FLIP, scaling the whole subtree for its duration.
 *
 * Starts settled: a screen mounted while a banner is already up has nothing to
 * animate, and sliding its content down on arrival would be a second movement
 * nobody asked for.
 */
export function useEasedPadTop(base: number, target: number, fullDuration: number) {
  const reserved = useSharedValue(target);
  const reduceMotion = usePrefersReducedMotion();
  const duration = reduceMotion ? 0 : fullDuration;

  React.useEffect(() => {
    reserved.value = withTiming(target, { duration, easing: Easing.out(Easing.cubic) });
    // A screen left mid-slide otherwise keeps ticking on the UI thread against
    // a shared value whose view is already gone.
    return () => cancelAnimation(reserved);
  }, [target, duration, reserved]);

  return useAnimatedStyle(() => ({ paddingTop: base + reserved.value }));
}

/** The few steps into the room a screen is opened with: the room comes nearer, and what stands in it comes up to meet the player. */
function useWalkIn() {
  const reduceMotion = usePrefersReducedMotion();
  const walk = useOwnedValue(reduceMotion || !comesFromARoom() ? 1 : 0);
  React.useEffect(() => walk.set(withTiming(1, { duration: Motion.duration.shake, easing: Easing.out(Easing.cubic) })), [walk]);
  const arriving = useAnimatedStyle(() => ({ opacity: Math.min(1, walk.get() * 2), transform: [{ scale: FROM + (1 - FROM) * walk.get() }] }));
  return { walk, arriving };
}

const FROM = 0.94;

interface MenuLayoutProps {
  children: React.ReactNode;
  /** Whose room this screen stands in. */
  room?: HomeMode;
  scrollable?: boolean;
  centered?: boolean;
  /**
   * The top pad is not a caller's to set: it carries the banner reservation and
   * is written from the UI thread, so a value here would be dropped on the first
   * frame with nothing to say so. Stated as a type rather than in a comment,
   * because the `paddingBottom: 0` three screens already pass is exactly the
   * gesture someone copies upward.
   */
  style?: Omit<ViewStyle, 'padding' | 'paddingVertical' | 'paddingTop'>;
  contentPad?: number;
  /** `null` opts a screen out — for the landscape bodies that size their own columns. */
  maxWidth?: number | null;
  /**
   * `false` for a screen whose only text field lives in a `<Modal>`: the modal
   * brings its own avoidance, and this one would move the screen behind it.
   */
  avoidsKeyboard?: boolean;
  scrollRef?: React.Ref<ScrollViewInstance>;
}

export function MenuLayout({
  children,
  room = NEUTRAL_ROOM,
  scrollable = true,
  centered = true,
  style,
  contentPad = CONTENT_H_PAD,
  maxWidth = MENU_MAX_W,
  avoidsKeyboard = true,
  scrollRef,
}: MenuLayoutProps) {
  const insets = useSafeAreaInsets();
  const bannerBottom = useBannerBottom();

  const { walk, arriving } = useWalkIn();
  const { hasMore, scroller } = useMoreBelow(MORE_BELOW_H);

  const wide = useIsLandscape();
  const paddingTop    = Math.max(insets.top, wide ? WIDE_TOP : contentPad);
  const paddingBottom = Math.max(insets.bottom, contentPad);
  const margin = wide ? WIDE_MARGIN : contentPad;
  const paddingLeft   = Math.max(insets.left + contentPad, margin);
  const paddingRight  = Math.max(insets.right + contentPad, margin);

  // A banner floats over the navigator at a z-index above it, so nothing here
  // is told it is there and the screen would otherwise lay itself out under it.
  // Eased on the banner's own step, so the content moves with it rather than
  // jumping clear a third of a second before it arrives.
  const padTopStyle = useEasedPadTop(
    paddingTop,
    Math.max(0, bannerBottom + TOP_GAP - paddingTop),
    SLIDE_DURATION
  );

  // `style` is merged after `centered` so callers can override layout — e.g.
  // justifyContent — without it being clobbered by the centered preset. Its type
  // has no top pad in it, which is the only reason `padTopStyle` can sit last.
  const contentStyle = [
    styles.bounded,
    { maxWidth: maxWidth ?? undefined },
    { paddingBottom, paddingLeft, paddingRight },
    centered && styles.centered,
    style,
    padTopStyle,
  ];

  return (
    <RoomModeProvider mode={room}>
    <View style={styles.root} role="main">
      <RoomBackdrop walk={walk} />
      {/* Only the scrollable branch below carries
          `automaticallyAdjustKeyboardInsets`, so only it can be left to move
          the focused field on its own. */}
      <Animated.View style={[styles.fill, arriving]}>
      <KeyboardAvoidingView
        style={styles.fill}
        behavior={
          avoidsKeyboard ? keyboardBehavior({ contentAdjustsInsets: scrollable }) : undefined
        }
      >
        {scrollable ? (
          <View style={styles.fill}>
            <ScrollView
              ref={scrollRef}
              style={styles.fill}
              contentContainerStyle={styles.scroll}
              keyboardShouldPersistTaps="handled"
              automaticallyAdjustKeyboardInsets
              showsVerticalScrollIndicator={false}
              {...scroller}
            >
              <Animated.View testID="menu-content" style={contentStyle}>{children}</Animated.View>
            </ScrollView>
            {/* A screen taller than its window otherwise ends flush at the
                bottom edge and reads as finished — /rules is 240% of a phone
                (#587). The platforms' own indicators do not answer it: they
                appear once you already scroll, which is the thing being
                decided against. */}
            {hasMore && (
              <BackdropFade testID="menu-more-below" style={styles.moreBelow} />
            )}
          </View>
        ) : (
          <View style={styles.fill}>
            <Animated.View testID="menu-content" style={contentStyle}>{children}</Animated.View>
          </View>
        )}
      </KeyboardAvoidingView>
      </Animated.View>
    </View>
    </RoomModeProvider>
  );
}

/**
 * The one region of a screen that absorbs spare height, so a tall window is a
 * bigger screen rather than the same screen with a void under it.
 *
 * It never shrinks: inside the outer ScrollView, content taller than the
 * window has to keep its own height and scroll, and `flex: 1`'s zero basis
 * would squeeze it into the viewport instead.
 */
const takesSlack: ViewStyle = { flexGrow: 1, flexShrink: 0, flexBasis: 'auto' };

export { CONTENT_H_PAD, takesSlack };

const styles = StyleSheet.create({
  root:     { flex: 1, backgroundColor: Colors.bg },
  fill:     { flex: 1 },
  scroll:   { flexGrow: 1 },
  // flexShrink defaults to 0 in React Native's flex model (unlike the web's
  // default of 1), so without it this container held its children's full
  // intrinsic height even when that exceeded the viewport — on a
  // `scrollable={false}` screen (room.tsx, lobby.tsx, quickmatch.tsx…) that
  // pushed the fixed footer below the fold instead of letting the screen's
  // own inner ScrollView take the overflow.
  bounded:  { width: '100%', alignSelf: 'center', flexGrow: 1, flexShrink: 1 },
  centered: { justifyContent: 'center', alignItems: 'center' },
  moreBelow: { position: 'absolute', left: 0, right: 0, bottom: 0, height: MORE_BELOW_H },
});
