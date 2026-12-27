import { useRef, useState } from "react";
import type { LayoutChangeEvent, NativeScrollEvent, NativeSyntheticEvent } from "react-native";

/** A one-off off the scale: how often a scroller reports where it is, once a frame, and not how long anything lasts. */
const SCROLL_THROTTLE_MS = 16;

/**
 * Whether a scroller's content goes on past its foot, and past its head, by more than half of `fadeH`, the height of
 * the fade that says so: with less left to travel the fade covers the end instead of pointing past it.
 * `head`: whether anything is drawn there at all.
 */
export function useMoreBelow(fadeH: number, { head = true }: { head?: boolean } = {}) {
  const scrolled = useRef({ viewportH: 0, contentH: 0, offsetY: 0, more: false, past: false });
  const [hasMore, setHasMore] = useState(false);
  const [hasPast, setHasPast] = useState(false);
  const measure = (next: Partial<typeof scrolled.current>) => {
    const m = Object.assign(scrolled.current, next);
    const more = m.contentH - m.offsetY - m.viewportH > fadeH / 2;
    const past = head && m.offsetY > fadeH / 2;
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
      onLayout: (e: LayoutChangeEvent) => measure({ viewportH: e.nativeEvent.layout.height }),
      onContentSizeChange: (_w: number, h: number) => measure({ contentH: h }),
      onScroll: (e: NativeSyntheticEvent<NativeScrollEvent>) => measure({ offsetY: e.nativeEvent.contentOffset.y }),
    },
  };
}
