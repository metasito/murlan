import React from "react";
import { ScrollView, StyleSheet, type StyleProp, type ViewStyle } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { OnSlab, Panel } from "@/components/Panel";
import { useMoreBelow } from "@/components/useMoreBelow";
import { a11yHidden } from "@/lib/a11y";
import { Enamel, Radius, withAlpha } from "@/lib/theme";

const FADE_H = 24;
/** Over whole rows, which end with the panel: no more than what they keep clear of it. */
const ROWS_FADE_H = 12;
/** Gone before the slab's edge, so nothing is cut by it. */
const FADE = { colors: [withAlpha(Enamel.ground, 0), Enamel.ground], locations: [0, 0.85] } as const;

/** What goes on past a slab's edge, fading out of sight before it. */
export function SlabFade({ edge, h = FADE_H, testID }: { edge: "head" | "foot"; h?: number; testID?: string }) {
  return <LinearGradient testID={testID} pointerEvents="none" {...FADE} style={[styles.fade, { height: h }, styles[edge]]} {...a11yHidden()} />;
}

/** A slab with more on it than it is high, one of several on its page: it scrolls by itself, and comes to rest on a whole row where `rowH` is given. */
export function ScrollPanel({ style, within, rowH, testID, children }: { style?: StyleProp<ViewStyle>; within?: StyleProp<ViewStyle>; rowH?: number; testID?: string; children: React.ReactNode }) {
  const fadeH = rowH ? ROWS_FADE_H : FADE_H;
  const { hasMore, hasPast, scroller } = useMoreBelow(fadeH);
  return (
    <Panel style={[styles.panel, style]}>
      <ScrollView testID={testID} contentContainerStyle={within} showsVerticalScrollIndicator={false} snapToInterval={rowH} decelerationRate={rowH ? "fast" : undefined} {...scroller}>
        <OnSlab.Provider value>{children}</OnSlab.Provider>
      </ScrollView>
      {hasPast && <SlabFade edge="head" h={fadeH} />}
      {hasMore && <SlabFade edge="foot" h={fadeH} testID="menu-more-below" />}
    </Panel>
  );
}

const styles = StyleSheet.create({
  panel: { overflow: "hidden" },
  fade: { position: "absolute", left: 0, right: 0 },
  head: { top: 0, borderTopLeftRadius: Radius.lg, borderTopRightRadius: Radius.lg, transform: [{ scaleY: -1 }] },
  foot: { bottom: 0, borderBottomLeftRadius: Radius.lg, borderBottomRightRadius: Radius.lg },
});
