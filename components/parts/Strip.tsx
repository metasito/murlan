import React, { type ReactNode } from "react";
import { ScrollView, StyleSheet, View, type NativeScrollEvent, type NativeSyntheticEvent, type StyleProp, type ViewStyle } from "react-native";
import { Slab, SlabKey } from "@/components/parts/Slab";
import { useTextRoom } from "@/components/textRoom";
import { useMoreBelow } from "@/components/useMoreBelow";
import { a11yGroup } from "@/lib/a11y";
import { fadedEdges } from "@/lib/platform";
import { Spacing } from "@/lib/theme";

const STRIP_H = 48;
const GAP = Spacing.slim;
/** How much of the next strip shows under the last whole one, going out of sight. */
const PEEK = 16;
/** The next ones are asked for this many strips before the end. */
const AHEAD = 3;

export const useStripH = (): number => STRIP_H * useTextRoom();

/** One entry of a list, on a strip of its own: of ivory where it is the player's. Pressed as a whole with `onPress`; without, `label` is said for it, or its parts say themselves. */
export function Strip({ own = false, h: given, label, onPress, testID, style, children }: { own?: boolean; /** Where one line of words is not enough. */ h?: number; label?: string; onPress?: () => void; testID?: string; style?: StyleProp<ViewStyle>; children: ReactNode }) {
  const least = useStripH();
  const h = given ?? least;
  if (onPress && label) {
    return (
      <SlabKey testID={testID} label={label} onPress={onPress} style={{ height: h }}>
        <View style={[styles.row, styles.fills, style]}>{children}</View>
      </SlabKey>
    );
  }
  return (
    <Slab testID={testID} of={own ? "ivory" : "slab"}>
      <View style={[styles.row, { height: h }, style]} {...(label !== undefined && a11yGroup(label))}>
        {children}
      </View>
    </Slab>
  );
}

/** Strips under one another in a room `h` high: it holds as many as are whole in it, comes to rest on whole ones, and where there are more the next one shows its edge. */
export function StripList({ h, count, row, onNear, testID, children }: { h: number; count: number; /** How high each is, where that is not a strip's own height. */ row?: number; /** The end is near, for a list that has more of them. */ onNear?: () => void; testID?: string; children: ReactNode }) {
  const least = useStripH();
  const step = (row ?? least) + GAP;
  const { hasPast, hasMore, scroller } = useMoreBelow(PEEK);
  const all = count * step;
  const fits = all <= h;
  const most = Math.max(1, Math.floor((h - PEEK) / step)) * step + PEEK;
  const onScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    scroller.onScroll(e);
    const { contentOffset, contentSize, layoutMeasurement } = e.nativeEvent;
    if (contentSize.height - contentOffset.y - layoutMeasurement.height < AHEAD * step) onNear?.();
  };
  return (
    <ScrollView
      testID={testID}
      style={[{ maxHeight: fits ? all : most }, styles.list, fadedEdges(hasPast ? PEEK : 0, hasMore ? PEEK : 0)]}
      showsVerticalScrollIndicator={false}
      snapToInterval={step}
      decelerationRate="fast"
      {...scroller}
      onScroll={onScroll}
    >
      <View style={styles.strips}>{children}</View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  list: { flexGrow: 0 },
  strips: { gap: GAP, paddingBottom: GAP },
  row: { flexDirection: "row", alignItems: "center", gap: Spacing.sm, paddingHorizontal: Spacing.cosy },
  fills: { flex: 1 },
});
