import React from 'react';
import {
  View, ScrollView, StyleSheet, StyleProp, ViewStyle, KeyboardAvoidingView, type ScrollViewInstance,
} from 'react-native';
import Animated, { LinearTransition, ReduceMotion } from 'react-native-reanimated';
import { usePrefersReducedMotion } from '@/lib/accessibility';
import { Motion, Spacing } from '@/lib/theme';
import { keyboardBehavior } from '@/lib/device/keyboard';
import { clipOverflow } from '@/lib/platform';
import { BackdropFade, SlabFade } from '@/components/BackdropFade';
import type { CardPlace } from '@/components/cardPlace';
import { ASIDE_GAP, usePage, type Page } from '@/components/pageFrame';
import { useOfflineBanner } from '@/components/OfflineBanner';
import { OnSlab, Panel } from '@/components/Panel';
import type { HomeMode } from '@/components/homeMenuModel';
import { Comes, PageRoom } from '@/components/PageRoom';
import { PressBeside } from '@/components/PressBeside';
import { useTextRoom } from '@/components/textRoom';
import { useMoreBelow } from '@/components/useMoreBelow';

const MORE_BELOW_H = 24;
/** A scroller cuts off what rises out of its frame or falls beside it: in a room it reaches this far up, and to the left as far as a portrait's shadow. */
const OVER = { up: Spacing.sm, left: 48 };
const PILL_LINE_H = 44;
/** A card goes to its new place (a keyboard came, a view grew) and never jumps to it. */
const CARD_MOVES = LinearTransition.duration(Motion.duration.travel).reduceMotion(ReduceMotion.Never);
/** A page this tall lying down holds more than a phone's: what is on its slab no longer hangs from the title row. */
const ROOMY = 400;

interface MenuFrameProps {
  children: React.ReactNode;
  /** The screen's title row, which stays while the rest scrolls. A screen that has one keeps the rest on one slab. */
  header?: React.ReactNode;
  /** The one large thing a screen is known by, given the room there is: beside the slab lying down, over it upright. It never scrolls, and without it the slab has its room. */
  aside?: (page: Page) => React.ReactNode;
  /** What is under the title row stands in the room itself, keys and tracks on no slab, and has all of it. */
  open?: boolean;
  /** The page is one framed card (components/OneCard.tsx), which finds its own place: beside the way back where the window is low, and over a keyboard. */
  card?: CardPlace;
  /** `false` for a form: its last key is never drawn half gone. */
  fades?: boolean;
  /** What stands at the head of the slab while the rest of it scrolls. */
  head?: React.ReactNode;
  scrollable?: boolean;
  centered?: boolean;
  style?: Omit<ViewStyle, 'padding' | 'paddingVertical' | 'paddingTop'>;
  /**
   * `false` for a screen whose only text field lives in a `<Modal>`: the modal
   * brings its own avoidance, and this one would move the screen behind it.
   */
  avoidsKeyboard?: boolean;
  /** With `open`: a press on what the scroller covers beside the page. */
  onBeside?: () => void;
  /** The end is near, for a page that has more to draw. */
  onNear?: () => void;
  scrollRef?: React.Ref<ScrollViewInstance>;
  /** On the scroller, for a screen whose tests know it by its own name. */
  scrollTestID?: string;
}

interface MenuLayoutProps extends MenuFrameProps {
  /** Whose room this screen stands in; without one, that of the screen it was opened from. */
  room?: HomeMode;
  /** What the screen stands on instead of the room's own floor, from edge to edge. */
  ground?: React.ReactNode;
}

/** The inside of every screen that is not a game: a title row that stays, one large thing, and one slab whose inside scrolls. */
export function MenuFrame({ children, header, aside: thing, open = false, card, fades = true, head, scrollable = true, centered = !header, style, avoidsKeyboard = true, onBeside, onNear, scrollRef, scrollTestID }: MenuFrameProps) {
  const page = usePage();
  const { lying } = page;
  const aside = thing?.(page);
  const roomy = lying && page.h >= ROOMY;
  // Text past what a slab beside or under its thing can hold: the whole page scrolls, as tall as it is.
  const onSlab = !!header && scrollable && !open;
  const { hasMore, hasPast, scroller } = useMoreBelow(MORE_BELOW_H, { head: onSlab });
  const tall = useTextRoom() > 1 && onSlab;
  const beside = lying && !!aside;
  const offline = useOfflineBanner();
  const reduceMotion = usePrefersReducedMotion();
  const over = Math.min(OVER.left, page.left);

  const inner = [centered && styles.centered, onSlab ? styles.onSlab : styles.bounded, style];
  const scrolls = (style: StyleProp<ViewStyle>, content: StyleProp<ViewStyle>, of: React.ReactNode) => (
    <ScrollView
      ref={scrollRef}
      testID={scrollTestID}
      style={style}
      contentContainerStyle={content}
      keyboardShouldPersistTaps="handled"
      automaticallyAdjustKeyboardInsets
      showsVerticalScrollIndicator={false}
      {...scroller}
      onScroll={(e) => {
        scroller.onScroll(e);
        const { contentOffset, contentSize, layoutMeasurement } = e.nativeEvent;
        if (contentSize.height - contentOffset.y < 2 * layoutMeasurement.height) onNear?.();
      }}
    >
      {onBeside && !onSlab && <PressBeside onPress={onBeside} />}
      {of}
    </ScrollView>
  );
  const content = <View testID="menu-content" style={inner}>{children}</View>;
  const scrolling = scrollable && !tall ? onSlab ? scrolls(styles.within, undefined, content) : scrolls([styles.fill, { marginTop: -OVER.up, marginLeft: -over }], [styles.scroll, { paddingTop: OVER.up, paddingLeft: over }], content) : content;
  // A list taller than its slab otherwise ends flush at the edge and reads as
  // finished (#587). The platforms' own indicators do not answer it: they
  // appear once you already scroll, which is the thing being decided against.
  const goesOn = fades && scrollable && !card && hasMore && (
    onSlab && !tall ? (
      <SlabFade edge="foot" testID="menu-more-below" />
    ) : (
      <BackdropFade testID="menu-more-below" style={styles.moreBelow} />
    )
  );

  const parts = (
    <View pointerEvents="box-none" style={[tall ? styles.partsTall : styles.parts, beside && styles.beside]}>
      {aside ? <Comes beat="thing" style={beside ? [!tall && !(roomy && head) && styles.asideBeside, { width: page.w }] : undefined}>{aside}</Comes> : null}
      <Comes beat="board" style={tall ? styles.slabTall : [styles.slabRoom, roomy && !head && styles.middle]}>
        <Panel clips={!tall} style={!tall && styles.slab}>
          <OnSlab.Provider value>
            {head ? <View style={styles.head}>{head}</View> : null}
            {scrolling}
          </OnSlab.Provider>
          {!tall && hasPast && <SlabFade edge="head" />}
          {!tall && goesOn}
        </Panel>
      </Comes>
    </View>
  );

  return (
    // Only the scrollable branch carries `automaticallyAdjustKeyboardInsets`, so only it can be left to
    // move the focused field on its own.
    <KeyboardAvoidingView
      style={styles.fill}
      pointerEvents="box-none"
      behavior={avoidsKeyboard && !card ? keyboardBehavior({ contentAdjustsInsets: scrollable }) : undefined}
    >
      <View testID="menu-page" pointerEvents="box-none" style={[styles.page, card?.beside && styles.pageBeside, { paddingTop: card?.beside ? card.ground.top : (card?.head ?? page.head.y), paddingBottom: card?.ground.foot ?? page.foot, paddingLeft: page.left, paddingRight: page.right }]}>
        {header ? <Comes beat="head" style={card?.beside ? { width: page.head.back, marginTop: card.head - card.ground.top, marginRight: page.head.gap } : undefined}>{header}</Comes> : null}
        {offline && !lying && !card && <View style={styles.underPill} />}
        {onSlab ? (
          <>
            {tall ? scrolls(styles.fill, undefined, parts) : parts}
            {tall && goesOn}
          </>
        ) : (
          <Comes beat={card ? "card" : "board"} style={styles.fill}>
            {card ? <Animated.View testID="menu-content" pointerEvents="box-none" layout={reduceMotion ? undefined : CARD_MOVES} style={{ marginLeft: card.x - card.ground.x, marginTop: card.y - card.ground.top, width: card.w, height: card.h }}>{children}</Animated.View> : scrolling}
            {goesOn}
          </Comes>
        )}
      </View>
    </KeyboardAvoidingView>
  );
}

export function MenuLayout({ room, ground, ...frame }: MenuLayoutProps) {
  return (
    <View style={[styles.root, clipOverflow]} role="main">
      <PageRoom mode={room} ground={ground}>
        <MenuFrame {...frame} />
      </PageRoom>
    </View>
  );
}

const styles = StyleSheet.create({
  asideBeside: { justifyContent: "center" },
  root:     { flex: 1, overflow: 'hidden' },
  fill:     { flex: 1 },
  scroll:   { flexGrow: 1 },
  page:     { flex: 1 },
  pageBeside: { flexDirection: 'row', alignItems: 'flex-start' },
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
  slab:     { flexShrink: 1, minHeight: 0 },
  head:     { padding: Spacing.sm, paddingBottom: Spacing.xs },
  within:   { flexGrow: 0, flexShrink: 1, minHeight: 0 },
  onSlab:   { padding: Spacing.md },
  moreBelow: { position: 'absolute', left: 0, right: 0, bottom: 0, height: MORE_BELOW_H },
});
