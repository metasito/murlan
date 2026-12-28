import React from 'react';
import { StyleSheet, type StyleProp, type ViewStyle } from 'react-native';
import { Gradient } from "@/components/parts/Gradient";
import { useRoomMode } from '@/components/roomMode';
import { Enamel, Menu, Radius, withAlpha } from '@/lib/theme';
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
    <Gradient
      testID={testID}
      colors={[withAlpha(foot, 0), foot, foot]}
      locations={[0, solidFrom, 1]}
      style={style}
      pointerEvents="none"
      {...a11yHidden()}
    />
  );
}

export const SLAB_FADE_H = 24;
/** Gone before the slab's edge, so nothing is cut by it. */
const FADE = { colors: [withAlpha(Enamel.ground, 0), Enamel.ground], locations: [0, 0.85] } as const;

const LEFTWARDS = 270;
const RIGHTWARDS = 90;

/** What goes on past a slab's edge, fading out of sight before it; `inside` is for a scroller that ends short of the slab's own corners. */
export function SlabFade({ edge, h = SLAB_FADE_H, inside = false, testID }: { edge: "head" | "foot"; h?: number; inside?: boolean; testID?: string }) {
  return <Gradient testID={testID} pointerEvents="none" {...FADE} style={[styles.fade, { height: h }, styles[edge], !inside && corners[edge]]} {...a11yHidden()} />;
}

/** The two of a scroller that ends inside its slab, `sideways` at its left and right. */
export function InsideFades({ hasPast, hasMore, sideways = false }: { hasPast: boolean; hasMore: boolean; sideways?: boolean }) {
  if (sideways) {
    return (
      <>
        {hasPast && <Gradient pointerEvents="none" {...FADE} angle={LEFTWARDS} style={[styles.sideFade, styles.left]} {...a11yHidden()} />}
        {hasMore && <Gradient testID="more-beside" pointerEvents="none" {...FADE} angle={RIGHTWARDS} style={[styles.sideFade, styles.right]} {...a11yHidden()} />}
      </>
    );
  }
  return (
    <>
      {hasPast && <SlabFade edge="head" inside />}
      {hasMore && <SlabFade edge="foot" inside testID="more-below" />}
    </>
  );
}

const styles = StyleSheet.create({
  fade: { position: "absolute", left: 0, right: 0 },
  head: { top: 0, transform: [{ scaleY: -1 }] },
  foot: { bottom: 0 },
  sideFade: { position: "absolute", top: 0, bottom: 0, width: SLAB_FADE_H },
  left: { left: 0 },
  right: { right: 0 },
});
const corners = StyleSheet.create({
  head: { borderTopLeftRadius: Radius.lg, borderTopRightRadius: Radius.lg },
  foot: { borderBottomLeftRadius: Radius.lg, borderBottomRightRadius: Radius.lg },
});
