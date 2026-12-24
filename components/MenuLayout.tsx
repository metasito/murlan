import React from 'react';
import {
  View, ScrollView, StyleSheet, ViewStyle, KeyboardAvoidingView, type ScrollViewInstance,
} from 'react-native';
import Animated, {
  Easing, useAnimatedStyle, withTiming,
} from 'react-native-reanimated';
import { LinearGradient } from 'expo-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useOwnedValue } from '@/lib/motion';
import { a11yHidden } from '@/lib/a11y';
import { Colors, Enamel, Motion, Radius, Spacing, withAlpha } from '@/lib/theme';
import { comesFromARoom } from '@/components/HomeBackdrop';
import { keyboardBehavior } from '@/lib/device/keyboard';
import { usePrefersReducedMotion } from '@/lib/accessibility';
import { BackdropFade } from '@/components/BackdropFade';
import { ASIDE_GAP, CONTENT_H_PAD, MENU_MAX_W, usePage, WIDE_FOOT, WIDE_TOP, type Page } from '@/components/pageFrame';
import { useDeviceOffline } from '@/components/OfflineBanner';
import { OnSlab, Panel } from '@/components/Panel';
import type { HomeMode } from '@/components/homeMenuModel';
import { RoomBackdrop } from '@/components/RoomBackdrop';
import { NEUTRAL_ROOM, RoomModeProvider } from '@/components/roomMode';
import { useBannerPadTop } from '@/components/bannerSpace';
import { useTextRoom } from '@/components/textRoom';
import { useMoreBelow } from '@/components/useMoreBelow';

const MORE_BELOW_H = 24;
const PILL_LINE_H = 44;
/** A page this tall lying down holds more than a phone's: what is on its slab no longer hangs from the title row. */
const ROOMY = 400;
/** Gone before the slab's edge, so nothing is cut by it. */
const MORE_BELOW_STOPS = [0, 0.85] as const;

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
  /** The one large thing a screen is known by, given the room there is: beside the slab lying down, over it upright. It never scrolls, and without it the slab has its room. */
  aside?: (page: Page) => React.ReactNode;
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
export function MenuFrame({ children, header, aside: thing, head, scrollable = true, centered = !header, style, avoidsKeyboard = true, scrollRef, scrollTestID }: MenuFrameProps) {
  const insets = useSafeAreaInsets();
  const { hasMore, scroller } = useMoreBelow(MORE_BELOW_H);
  const page = usePage();
  const { lying } = page;
  const aside = thing?.(page);
  const roomy = lying && page.h >= ROOMY;
  // Text past what a slab beside or under its thing can hold: the whole page scrolls, as tall as it is.
  const tall = useTextRoom() > 1 && !!header && scrollable;
  const beside = lying && !!aside;
  const offline = useDeviceOffline();

  const paddingTop    = Math.max(insets.top, lying ? WIDE_TOP : CONTENT_H_PAD);
  const paddingBottom = Math.max(insets.bottom, header && lying ? WIDE_FOOT : CONTENT_H_PAD);

  // A banner floats over the navigator at a z-index above it, so nothing here
  // is told it is there and the screen would otherwise lay itself out under it.
  // Eased on the banner's own step, so the content moves with it rather than
  // jumping clear a third of a second before it arrives.
  const padTopStyle = useBannerPadTop(paddingTop);

  const inner = [centered && styles.centered, header && scrollable ? styles.onSlab : styles.bounded, style];
  const scrolls = (style: ViewStyle, content: ViewStyle | undefined, of: React.ReactNode) => (
    <ScrollView
      ref={scrollRef}
      testID={scrollTestID}
      style={style}
      contentContainerStyle={content}
      keyboardShouldPersistTaps="handled"
      automaticallyAdjustKeyboardInsets
      showsVerticalScrollIndicator={false}
      {...scroller}
    >
      {of}
    </ScrollView>
  );
  const content = <View testID="menu-content" style={inner}>{children}</View>;
  const scrolling = scrollable && !tall ? scrolls(header ? styles.within : styles.fill, header ? undefined : styles.scroll, content) : content;
  // A list taller than its slab otherwise ends flush at the edge and reads as
  // finished (#587). The platforms' own indicators do not answer it: they
  // appear once you already scroll, which is the thing being decided against.
  const goesOn = hasMore && (
    header && !tall ? (
      <LinearGradient testID="menu-more-below" pointerEvents="none" colors={[withAlpha(Enamel.ground, 0), Enamel.ground]} locations={MORE_BELOW_STOPS} style={[styles.moreBelow, styles.moreWithin]} {...a11yHidden()} />
    ) : (
      <BackdropFade testID="menu-more-below" style={styles.moreBelow} />
    )
  );

  const parts = (
    <View pointerEvents="box-none" style={[tall ? styles.partsTall : styles.parts, beside && styles.beside]}>
      {aside ? <View pointerEvents="box-none" style={beside ? [!tall && !(roomy && head) && styles.asideBeside, { width: page.w }] : undefined}>{aside}</View> : null}
      <View pointerEvents="box-none" style={tall ? styles.slabTall : [styles.slabRoom, roomy && !head && styles.middle]}>
        <Panel style={!tall && styles.slab}>
          <OnSlab.Provider value>
            {head ? <View style={styles.head}>{head}</View> : null}
            {scrolling}
          </OnSlab.Provider>
          {!tall && goesOn}
        </Panel>
      </View>
    </View>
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
      <Animated.View testID="menu-page" pointerEvents="box-none" style={[styles.page, { paddingBottom, paddingLeft: page.left, paddingRight: page.right }, padTopStyle]}>
        {header}
        {offline && !lying && <View style={styles.underPill} />}
        {header && scrollable ? (
          <>
            {tall ? scrolls(styles.fill, undefined, parts) : parts}
            {tall && goesOn}
          </>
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

/** The room a page stands in, and the way into it. */
export function PageRoom({ mode, children }: { mode: HomeMode; children: React.ReactNode }) {
  const { walk, arriving } = useWalkIn();
  return (
    <RoomModeProvider mode={mode}>
      <RoomBackdrop walk={walk} />
      <Animated.View pointerEvents="box-none" style={[styles.fill, arriving]}>{children}</Animated.View>
    </RoomModeProvider>
  );
}

export function MenuLayout({ room = NEUTRAL_ROOM, ...frame }: MenuLayoutProps) {
  return (
    <View style={styles.root} role="main">
      <PageRoom mode={room}>
        <MenuFrame {...frame} />
      </PageRoom>
    </View>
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
  /** Clipped, or a field that takes focus scrolls the browser's page by what a shadow reaches past the window. */
  root:     { flex: 1, backgroundColor: Colors.bg, overflow: 'hidden' },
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
  /** The offline pill's own line: on an upright window it stands under the title row (components/OfflineBanner.tsx). */
  underPill: { height: PILL_LINE_H },
  parts:    { flex: 1, minHeight: 0, gap: Spacing.md },
  /** Room for the hats, which rise out of their frames and which a scroller cuts off. */
  partsTall: { paddingTop: Spacing.lg, gap: Spacing.md },
  slabTall: { flexGrow: 1, flexShrink: 1 },
  beside:   { flexDirection: 'row', gap: ASIDE_GAP },
  /** Not under a head: rows that come and go would move it under the finger. */
  middle:   { justifyContent: 'center' },
  /** The slab is as tall as what is on it, up to the room there is. */
  slabRoom: { flex: 1, minHeight: 0 },
  slab:     { flexShrink: 1, minHeight: 0, overflow: 'hidden' },
  head:     { padding: Spacing.sm, paddingBottom: Spacing.xs },
  within:   { flexGrow: 0, flexShrink: 1, minHeight: 0 },
  onSlab:   { padding: Spacing.md },
  moreBelow: { position: 'absolute', left: 0, right: 0, bottom: 0, height: MORE_BELOW_H },
  moreWithin: { borderBottomLeftRadius: Radius.lg, borderBottomRightRadius: Radius.lg },
});
