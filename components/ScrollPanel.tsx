import React from "react";
import { ScrollView, StyleSheet, type StyleProp, type ViewStyle } from "react-native";
import { SLAB_FADE_H, SlabFade } from "@/components/BackdropFade";
import { OnSlab, Panel } from "@/components/Panel";
import { useMoreBelow } from "@/components/useMoreBelow";

/** Over whole rows, which end with the panel: no more than what they keep clear of it. */
const ROWS_FADE_H = 12;
/** A slab with more on it than it is high, one of several on its page: it scrolls by itself, and comes to rest on a whole row where `rowH` is given. */
export function ScrollPanel({ style, within, rowH, testID, children }: { style?: StyleProp<ViewStyle>; within?: StyleProp<ViewStyle>; rowH?: number; testID?: string; children: React.ReactNode }) {
  const fadeH = rowH ? ROWS_FADE_H : SLAB_FADE_H;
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
});
