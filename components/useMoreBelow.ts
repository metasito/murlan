import { useRef, useState } from "react";
import type { LayoutChangeEvent, NativeScrollEvent, NativeSyntheticEvent } from "react-native";

const SCROLL_THROTTLE_MS = 16;

/**
 * Whether a scroller's content goes on past its foot by more than half of `fadeH`, the height of the
 * fade that says so: with less left to travel the fade covers the end instead of pointing past it.
 */
export function useMoreBelow(fadeH: number) {
  const scrolled = useRef({ viewportH: 0, contentH: 0, offsetY: 0, more: false });
  const [hasMore, setHasMore] = useState(false);
  const measure = (next: Partial<typeof scrolled.current>) => {
    const m = Object.assign(scrolled.current, next);
    const more = m.contentH - m.offsetY - m.viewportH > fadeH / 2;
    // Against the last value set, not the render's: two measurements can land in one batch.
    if (more === m.more) return;
    m.more = more;
    setHasMore(more);
  };
  return {
    hasMore,
    scroller: {
      scrollEventThrottle: SCROLL_THROTTLE_MS,
      onLayout: (e: LayoutChangeEvent) => measure({ viewportH: e.nativeEvent.layout.height }),
      onContentSizeChange: (_w: number, h: number) => measure({ contentH: h }),
      onScroll: (e: NativeSyntheticEvent<NativeScrollEvent>) => measure({ offsetY: e.nativeEvent.contentOffset.y }),
    },
  };
}
