import React from 'react';
import {
  View, ScrollView, StyleSheet, ViewStyle, KeyboardAvoidingView, type ScrollViewInstance,
} from 'react-native';
import Animated, {
  cancelAnimation, Easing, useAnimatedStyle, useSharedValue, withTiming,
} from 'react-native-reanimated';
import { LinearGradient } from 'expo-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useOwnedValue } from '@/lib/motion';
import { a11yHidden } from '@/lib/a11y';
import { Colors, Enamel, Motion, Radius, Spacing, withAlpha } from '@/lib/theme';
import { comesFromARoom } from '@/components/HomeBackdrop';
import { keyboardBehavior } from '@/lib/device/keyboard';
import { usePrefersReducedMotion } from '@/lib/accessibility';
import { useBannerBottom } from '@/context/NotificationContext';
import { BackdropFade } from '@/components/BackdropFade';
import { CONTENT_H_PAD, MENU_MAX_W, useAside, WIDE_FOOT, WIDE_MARGIN, WIDE_TOP } from '@/components/pageFrame';
import { OnSlab, Panel } from '@/components/Panel';
import type { HomeMode } from '@/components/homeMenuModel';
import { RoomBackdrop } from '@/components/RoomBackdrop';
import { NEUTRAL_ROOM, RoomModeProvider } from '@/components/roomMode';
import { SLIDE_DURATION, TOP_GAP } from '@/components/NotificationBanner';
import { useMoreBelow } from '@/components/useMoreBelow';

const MORE_BELOW_H = 24;
/** Gone before the slab's edge, so nothing is cut by it. */
const MORE_BELOW_STOPS = [0, 0.85] as const;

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

interface MenuFrameProps {
  children: React.ReactNode;
  /** The screen's title row, which stays while the rest scrolls. A screen that has one keeps the rest on one slab. */
  header?: React.ReactNode;
  /** The one large thing a screen is known by: beside the slab lying down, over it upright. It never scrolls. */
  aside?: React.ReactNode;
  /** What stands at the head of the slab while the rest of it scrolls. */
  head?: React.ReactNode;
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
  /**
   * `false` for a screen whose only text field lives in a `<Modal>`: the modal
   * brings its own avoidance, and this one would move the screen behind it.
   */
  avoidsKeyboard?: boolean;
  scrollRef?: React.Ref<ScrollViewInstance>;
  /** On the scroller, for a screen whose tests know it by its own name. */
  scrollTestID?: string;
}

interface MenuLayoutProps extends MenuFrameProps {
  /** Whose room this screen stands in. */
  room?: HomeMode;
}

/** The inside of every screen that is not a game: a title row that stays, one large thing, and one slab whose inside scrolls. */
export function MenuFrame({ children, header, aside, head, scrollable = true, centered = !header, style, avoidsKeyboard = true, scrollRef, scrollTestID }: MenuFrameProps) {
  const insets = useSafeAreaInsets();
  const bannerBottom = useBannerBottom();
  const { hasMore, scroller } = useMoreBelow(MORE_BELOW_H);
  const { lying, w: asideW } = useAside();
  const beside = lying && !!aside;

  const paddingTop    = Math.max(insets.top, lying ? WIDE_TOP : CONTENT_H_PAD);
  const paddingBottom = Math.max(insets.bottom, header && lying ? WIDE_FOOT : CONTENT_H_PAD);
  const margin = lying ? WIDE_MARGIN : CONTENT_H_PAD;
  const paddingLeft   = Math.max(insets.left + CONTENT_H_PAD, margin);
  const paddingRight  = Math.max(insets.right + CONTENT_H_PAD, margin);

  // A banner floats over the navigator at a z-index above it, so nothing here
  // is told it is there and the screen would otherwise lay itself out under it.
  // Eased on the banner's own step, so the content moves with it rather than
  // jumping clear a third of a second before it arrives.
  const padTopStyle = useEasedPadTop(
    paddingTop,
    Math.max(0, bannerBottom + TOP_GAP - paddingTop),
    SLIDE_DURATION
  );

  const inner = [centered && styles.centered, header && scrollable ? styles.onSlab : styles.bounded, style];
  const scrolling = scrollable ? (
    <ScrollView
      ref={scrollRef}
      testID={scrollTestID}
      style={header ? styles.within : styles.fill}
      contentContainerStyle={header ? undefined : styles.scroll}
      keyboardShouldPersistTaps="handled"
      automaticallyAdjustKeyboardInsets
      showsVerticalScrollIndicator={false}
      {...scroller}
    >
      <View testID="menu-content" style={inner}>{children}</View>
    </ScrollView>
  ) : (
    <View testID="menu-content" style={inner}>{children}</View>
  );
  // A list taller than its slab otherwise ends flush at the edge and reads as
  // finished (#587). The platforms' own indicators do not answer it: they
  // appear once you already scroll, which is the thing being decided against.
  const goesOn = hasMore && (
    header ? (
      <LinearGradient testID="menu-more-below" pointerEvents="none" colors={[withAlpha(Enamel.ground, 0), Enamel.ground]} locations={MORE_BELOW_STOPS} style={[styles.moreBelow, styles.moreWithin]} {...a11yHidden()} />
    ) : (
      <BackdropFade testID="menu-more-below" style={styles.moreBelow} />
    )
  );

  return (
    // Only the scrollable branch carries `automaticallyAdjustKeyboardInsets`, so only it can be left to
    // move the focused field on its own.
    <KeyboardAvoidingView
      style={styles.fill}
      pointerEvents="box-none"
      behavior={avoidsKeyboard ? keyboardBehavior({ contentAdjustsInsets: scrollable }) : undefined}
    >
      {/* `padTopStyle` last: no caller's style reaches it, by its type. */}
      <Animated.View testID="menu-page" pointerEvents="box-none" style={[styles.page, { paddingBottom, paddingLeft, paddingRight }, padTopStyle]}>
        {header}
        {header && scrollable ? (
          <View pointerEvents="box-none" style={[styles.parts, beside && styles.beside]}>
            {aside ? <View pointerEvents="box-none" style={beside ? [styles.asideBeside, { width: asideW }] : undefined}>{aside}</View> : null}
            <View pointerEvents="box-none" style={styles.slabRoom}>
              <Panel style={styles.slab}>
                <OnSlab.Provider value>
                  {head ? <View style={styles.head}>{head}</View> : null}
                  {scrolling}
                </OnSlab.Provider>
                {goesOn}
              </Panel>
            </View>
          </View>
        ) : (
          <>
            {scrolling}
            {goesOn}
          </>
        )}
      </Animated.View>
    </KeyboardAvoidingView>
  );
}

export function MenuLayout({ room = NEUTRAL_ROOM, ...frame }: MenuLayoutProps) {
  const { walk, arriving } = useWalkIn();
  return (
    <RoomModeProvider mode={room}>
      <View style={styles.root} role="main">
        <RoomBackdrop walk={walk} />
        <Animated.View style={[styles.fill, arriving]}>
          <MenuFrame {...frame} />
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

export { takesSlack };

const styles = StyleSheet.create({
  asideBeside: { justifyContent: "center" },
  root:     { flex: 1, backgroundColor: Colors.bg },
  fill:     { flex: 1 },
  scroll:   { flexGrow: 1 },
  page:     { flex: 1, width: '100%', maxWidth: MENU_MAX_W, alignSelf: 'center' },
  // flexShrink defaults to 0 in React Native's flex model (unlike the web's
  // default of 1), so without it this container held its children's full
  // intrinsic height even when that exceeded the viewport, and pushed a fixed
  // footer below the fold instead of letting the screen's own inner
  // ScrollView take the overflow.
  bounded:  { width: '100%', alignSelf: 'center', flexGrow: 1, flexShrink: 1 },
  centered: { justifyContent: 'center', alignItems: 'center' },
  parts:    { flex: 1, minHeight: 0, gap: Spacing.md },
  beside:   { flexDirection: 'row', gap: Spacing.lg },
  /** The slab is as tall as what is on it, up to the room there is. */
  slabRoom: { flex: 1, minHeight: 0 },
  slab:     { flexShrink: 1, minHeight: 0, overflow: 'hidden' },
  head:     { padding: Spacing.sm, paddingBottom: Spacing.xs },
  within:   { flexGrow: 0, flexShrink: 1, minHeight: 0 },
  onSlab:   { padding: Spacing.md },
  moreBelow: { position: 'absolute', left: 0, right: 0, bottom: 0, height: MORE_BELOW_H },
  moreWithin: { borderBottomLeftRadius: Radius.lg, borderBottomRightRadius: Radius.lg },
});
