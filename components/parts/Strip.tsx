import React, { useState, type ReactNode } from "react";
import { ScrollView, StyleSheet, View, type NativeScrollEvent, type NativeSyntheticEvent, type StyleProp, type ViewStyle } from "react-native";
import { Slab, SlabKey } from "@/components/parts/Slab";
import { useTextRoom } from "@/components/textRoom";
import { useMoreBelow } from "@/components/useMoreBelow";
import { a11yGroup } from "@/lib/a11y";
import { fadedEdges } from "@/lib/platform";
import { Spacing } from "@/lib/theme";

const STRIP_H = 48;
/** The columns every list has alike: the place at its head, the number, and past that a key as wide as a finger with this at its end. */
export const STRIP = { place: 32, number: 52, end: Spacing.xs };
const GAP = Spacing.slim;
/** How much of the next strip shows at least under the last whole one, going out of sight. */
const PEEK = Spacing.cosy;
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

/** The player's own among the strips of a list: `at` which place, or -1 where it is not in it. */
interface Own {
  at: number;
  /** Stands at the list's foot in the place of its last whole strip, for as long as the player's own is out of sight. */
  strip: ReactNode;
}

/** Strips under one another in a room `h` high: it holds as many as are whole in it, comes to rest on whole ones, and where there are more the next one goes out of sight at its foot. */
export function StripList({ h: room, count, row, own, onNear, testID, children }: { h: number; count: number; own?: Own; /** How high each is, where that is not a strip's own height. */ row?: number; /** The end is near, for a list that has more of them. */ onNear?: () => void; testID?: string; children: ReactNode }) {
  const least = useStripH();
  const step = (row ?? least) + GAP;
  const { hasPast, hasMore, scroller } = useMoreBelow(PEEK);
  const all = count * step;
  const wholeIn = (space: number) => Math.max(1, Math.floor((space - PEEK) / step));
  // Told by the whole room, whether or not the foot is taken: as the player's own comes to the foot it takes the place of the strip that stood there for it.
  const most = wholeIn(room) * step + PEEK;
  const [seen, setSeen] = useState<{ at: number; inSight: boolean } | null>(null);
  const at = own?.at ?? 0;
  // Until the list is moved it stands at its head.
  const inSight = at >= 0 && (all <= room || (seen?.at === at ? seen.inSight : at < wholeIn(room)));
  const h = own && !inSight ? room - step : room;
  const fits = all <= h;
  // What is left under the last whole one is the next one's, which goes out of sight over all of it.
  const rest = h - wholeIn(h) * step;
  const onScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    scroller.onScroll(e);
    const { contentOffset, contentSize, layoutMeasurement } = e.nativeEvent;
    if (contentSize.height - contentOffset.y - layoutMeasurement.height < AHEAD * step) onNear?.();
    if (!own || at < 0) return;
    const { y } = contentOffset;
    const now = at * step >= y - GAP && (at + 1) * step - GAP <= y + most;
    if (now !== inSight || seen?.at !== at) setSeen({ at, inSight: now });
  };
  const list = (
    <ScrollView
      testID={testID}
      style={[{ maxHeight: fits ? all : h }, styles.list, fadedEdges(!hasPast ? 0 : hasMore ? PEEK : rest, hasMore ? rest : 0)]}
      showsVerticalScrollIndicator={false}
      snapToInterval={step}
      decelerationRate="fast"
      {...scroller}
      onScroll={onScroll}
    >
      <View style={styles.strips}>{children}</View>
    </ScrollView>
  );
  if (!own) return list;
  return (
    <View>
      {list}
      {!inSight && <View style={styles.foot}>{own.strip}</View>}
    </View>
  );
}

const styles = StyleSheet.create({
  list: { flexGrow: 0 },
  strips: { gap: GAP, paddingBottom: GAP },
  foot: { marginTop: GAP },
  row: { flexDirection: "row", alignItems: "center", gap: Spacing.sm, paddingHorizontal: Spacing.cosy },
  fills: { flex: 1 },
});
