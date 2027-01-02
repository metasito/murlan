import { useRef, useState, type ComponentProps, type ReactNode } from "react";
import { Pressable as NativePressable, type GestureResponderEvent, type Insets, type PressableStateCallbackType } from "react-native";
import { pointerHover } from "@/lib/platform";

/** How far React Native lets a finger stray off a pressable, in points: Pressability.js's own. */
const STRAY = { top: 20, left: 20, right: 20, bottom: 30 };

/**
 * React Native's own, for a view that moves. Reanimated moves one without telling the shadow tree (package.json's
 * `*_SYNCHRONOUSLY_UPDATE_UI_PROPS`), and Pressability measures it there: a finger that stirs on a view drawn elsewhere has
 * "left" it, and the press is dropped. A touch that lands outside what is measured gets a box of the view's size about the
 * finger instead, given as offsets from the measured one: negative on the side the view came from.
 * Where on the view it landed is unknown, so near an edge a slide-off is let go up to half the view late.
 */
export function Pressable({ onPressIn, onPressMove, hitSlop, style, ...props }: ComponentProps<typeof NativePressable>): ReactNode {
  // A dead key does not light up, nor the dark beside a sheet, which is pressed to close it and is no key.
  const hover = props.disabled || props.accessible === false ? null : pointerHover;
  const styled = !hover ? style : typeof style === "function" ? (state: PressableStateCallbackType) => [hover, style(state)] : [hover, style];
  const [reach, setReach] = useState<Insets>();
  const moving = useRef<number>(null);
  const slop = (side: keyof Insets) => (typeof hitSlop === "number" ? hitSlop : hitSlop?.[side]) ?? 0;
  const begins = (e: GestureResponderEvent) => {
    const view = e?.currentTarget;
    // Pressability calls this again, with the move's own event, when a finger that left comes back. React Native reuses event objects, so the time tells them apart.
    if (typeof view === "object" && e.nativeEvent.timestamp !== moving.current) {
      const { pageX, pageY } = e.nativeEvent;
      view?.measure?.((_x, _y, w, h, x, y) => {
        const [left, right] = [x - slop("left"), x + w + slop("right")];
        const [top, bottom] = [y - slop("top"), y + h + slop("bottom")];
        const moved = pageX < left || pageX > right || pageY < top || pageY > bottom;
        setReach(
          moved
            ? {
                left: left - (pageX - w / 2) + STRAY.left,
                right: pageX + w / 2 - right + STRAY.right,
                top: top - (pageY - h / 2) + STRAY.top,
                bottom: pageY + h / 2 - bottom + STRAY.bottom,
              }
            : undefined
        );
      });
    }
    onPressIn?.(e);
  };
  const moves = (e: GestureResponderEvent) => {
    moving.current = e.nativeEvent.timestamp;
    onPressMove?.(e);
  };
  return <NativePressable {...props} style={styled} hitSlop={hitSlop} pressRetentionOffset={reach} onPressIn={begins} onPressMove={moves} />;
}
