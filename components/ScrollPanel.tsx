import React from "react";
import { ScrollView, type StyleProp, type ViewStyle } from "react-native";
import { SLAB_FADE_H, SlabFade } from "@/components/BackdropFade";
import { OnSlab, Panel } from "@/components/Panel";
import { useMoreBelow } from "@/components/useMoreBelow";

/** A slab with more on it than it is high, one of several on its page: it scrolls by itself, and comes to rest on a whole row where `rowH` is given. */
export function ScrollPanel({ style, within, rowH, testID, children }: { style?: StyleProp<ViewStyle>; within?: StyleProp<ViewStyle>; rowH?: number; testID?: string; children: React.ReactNode }) {
  const { hasMore, hasPast, scroller } = useMoreBelow(SLAB_FADE_H);
  return (
    <Panel clips style={style}>
      <ScrollView testID={testID} contentContainerStyle={within} showsVerticalScrollIndicator={false} snapToInterval={rowH} decelerationRate={rowH ? "fast" : undefined} {...scroller}>
        <OnSlab.Provider value>{children}</OnSlab.Provider>
      </ScrollView>
      {hasPast && <SlabFade edge="head" />}
      {hasMore && <SlabFade edge="foot" testID="menu-more-below" />}
    </Panel>
  );
}
