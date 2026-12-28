import { useRef, useState } from "react";
import type { LayoutChangeEvent, NativeScrollEvent, NativeSyntheticEvent } from "react-native";

/** A one-off off the scale: how often a scroller reports where it is, once a frame, and not how long anything lasts. */
const SCROLL_THROTTLE_MS = 16;

/**
 * Whether a scroller's content goes on past its foot, and past its head, by more than half of `fadeH`, the height of
 * the fade that says so: with less left to travel the fade covers the end instead of pointing past it.
 * `head`: whether anything is drawn there at all. `sideways`: of a scroller that runs from left to right.
 */
export function useMoreBelow(fadeH: number, { head = true, sideways = false }: { head?: boolean; sideways?: boolean } = {}) {
  const scrolled = useRef({ viewport: 0, content: 0, offset: 0, more: false, past: false });
  const [hasMore, setHasMore] = useState(false);
  const [hasPast, setHasPast] = useState(false);
  const measure = (next: Partial<typeof scrolled.current>) => {
    const m = Object.assign(scrolled.current, next);
    const more = m.content - m.offset - m.viewport > fadeH / 2;
    const past = head && m.offset > fadeH / 2;
    // Against the last value set, not the render's: two measurements can land in one batch.
    if (more !== m.more) setHasMore(more);
    if (past !== m.past) setHasPast(past);
    m.more = more;
    m.past = past;
  };
  return {
    hasMore,
    hasPast,
    scroller: {
      scrollEventThrottle: SCROLL_THROTTLE_MS,
      onLayout: (e: LayoutChangeEvent) => measure({ viewport: sideways ? e.nativeEvent.layout.width : e.nativeEvent.layout.height }),
      onContentSizeChange: (w: number, h: number) => measure({ content: sideways ? w : h }),
      onScroll: (e: NativeSyntheticEvent<NativeScrollEvent>) => measure({ offset: e.nativeEvent.contentOffset[sideways ? "x" : "y"] }),
    },
  };
}
