// A continuous 0..1 control on the gesture-handler + reanimated already in
// the app. `@react-native-community/slider` was the obvious dependency and
// is not the answer: its react-native-web layer is the one part of this
// app's web build it would put at risk (#342).
import { useCallback } from "react";
import { Platform, StyleSheet, View, type KeyDownEvent, type LayoutChangeEvent } from "react-native";
import { GestureDetector, usePanGesture } from "react-native-gesture-handler";
import { scheduleOnRN } from "react-native-worklets";
import Animated, { useAnimatedStyle, useDerivedValue, useSharedValue, withTiming } from "react-native-reanimated";
import { usePrefersReducedMotion } from "@/lib/accessibility";
import { useZoom } from "@/lib/device/orientation";
import { a11yHidden, a11yState, a11yValue } from "@/lib/a11y";
import { Enamel, Motion, Radius, Surface, TOUCH_TARGET_MIN } from "@/lib/theme";
import { uiFeedback } from "@/lib/device/feedback";
import { clamp01 } from "@/lib/timeline/easing";

const TRACK_H = 8;
// Only what is drawn. The touch target is the whole full-width, 44pt-tall row
// the gesture is attached to, so the disc can be sized for the eye.
const THUMB = 24;
/** The range the 0..1 position is announced over: `accessibilityValue` holds
 * whole numbers only (lib/a11y.tsx). */
const PERCENT = 100;
/** One VoiceOver/keyboard press worth of adjustment. */
const STEP = 0.05;
/** A slider's keys are both axes, not just the horizontal pair. */
const KEY_DELTA: Record<string, number> = {
  ArrowRight: STEP,
  ArrowUp: STEP,
  ArrowLeft: -STEP,
  ArrowDown: -STEP,
  // The whole range, which `step` stops at the end.
  Home: -1,
  End: 1,
};
/** Horizontal travel before the pan claims the touch from the sheet's scroll. */
const ACTIVATE_DX = 10;
/** The drag emits one value per whole percent, which is all the label shows. */
const EMIT_STEPS = 100;
const DISABLED_OPACITY = 0.4;

export function Slider({
  value,
  onValueChange,
  a11yLabel,
  valueText,
  disabled = false,
  scale = 1,
}: {
  value: number;
  onValueChange: (next: number) => void;
  a11yLabel: string;
  /** Announced by VoiceOver/TalkBack as the control's current value. */
  valueText: string;
  disabled?: boolean;
  /** Draws the track, the disc and the target larger, for a row whose words are. */
  scale?: number;
}) {
  const thumb = THUMB * scale;
  const reduceMotion = usePrefersReducedMotion();
  const zoom = useZoom();
  // The usable travel: the container's own width, minus the thumb, so the
  // thumb's centre never leaves it.
  const travel = useSharedValue(0);
  // Live only while a finger is on the thumb — `value` (the settled prop) is
  // read directly the rest of the time, through `displayProgress` below.
  // Never synced from `value` via an effect: a shared value written by both
  // a gesture and a `useEffect` is one the React Compiler refuses to compile
  // (tests/ui-rules/reactCompiler.test.ts).
  const isDragging = useSharedValue(false);
  const dragStart = useSharedValue(value);
  const dragStartX = useSharedValue(0);
  const dragProgress = useSharedValue(value);
  const emitted = useSharedValue(value);

  function onLayout(e: LayoutChangeEvent) {
    travel.value = Math.max(0, e.nativeEvent.layout.width - thumb);
  }

  const dragged = (next: number) => {
    onValueChange(next);
    if (next === 0 || next === 1) uiFeedback("light");
  };

  const step = useCallback(
    (delta: number) => {
      if (disabled) return;
      onValueChange(clamp01(value + delta));
    },
    [disabled, onValueChange, value]
  );

  const pan = usePanGesture({
    testID: a11yLabel,
    enabled: !disabled,
    // Horizontal only: the settings sheet scrolls vertically under this row, and
    // a pan that claims every direction is a row you cannot scroll the sheet by.
    activeOffsetX: [-ACTIVATE_DX, ACTIVATE_DX],
    onActivate: (e) => {
      isDragging.value = true;
      dragStart.value = value;
      // Activation has already cost ACTIVATE_DX of travel; counting it jumps.
      dragStartX.value = e.translationX;
      emitted.value = value;
    },
    onUpdate: (e) => {
      if (travel.value <= 0) return;
      const next = clamp01(dragStart.value + (e.translationX - dragStartX.value) / zoom / travel.value);
      dragProgress.value = next;
      // Every settled value is written to storage (context/SettingsContext.tsx),
      // so the drag emits per visible step rather than per frame.
      const stepped = Math.round(next * EMIT_STEPS) / EMIT_STEPS;
      if (stepped !== emitted.value) {
        emitted.value = stepped;
        scheduleOnRN(dragged, stepped);
      }
    },
    onDeactivate: () => {
      isDragging.value = false;
    },
  });

  const displayProgress = useDerivedValue(() => {
    if (isDragging.value) return dragProgress.value;
    return withTiming(value, { duration: reduceMotion ? 0 : Motion.duration.tap });
  });

  // Until the row is measured there is no right place for either.
  const thumbStyle = useAnimatedStyle(() => ({
    opacity: travel.value <= 0 ? 0 : 1,
    transform: [{ translateX: displayProgress.value * travel.value }],
  }));
  // The fill ends under the thumb's centre, and the thumb's travel is the
  // container's width short of its own diameter.
  const fillStyle = useAnimatedStyle(() => {
    const width = travel.value + thumb;
    const filled = displayProgress.value * travel.value + thumb / 2;
    return { opacity: travel.value <= 0 ? 0 : 1, transform: [{ scaleX: Math.max(filled / width, 0.001) }] };
  });

  // react-native-web forwards this straight to the DOM; native reaches
  // "adjustable" through VoiceOver/TalkBack's own swipe gesture instead.
  const webKeyProps =
    Platform.OS === "web"
      ? {
          tabIndex: (disabled ? -1 : 0) as 0 | -1,
          onKeyDown: (e: KeyDownEvent) => {
            const delta = KEY_DELTA[e.nativeEvent.key];
            if (delta === undefined) return;
            e.preventDefault();
            step(delta);
          },
        }
      : {};

  return (
    <GestureDetector gesture={pan}>
      <View
        onLayout={onLayout}
        style={[styles.container, { minHeight: TOUCH_TARGET_MIN * scale }, disabled && styles.disabled]}
        // The children are hidden, so without this iOS has no element here at
        // all: `accessible` is what sets `isAccessibilityElement` on a View.
        accessible
        accessibilityLabel={a11yLabel}
        {...a11yState({ role: "adjustable", disabled })}
        {...a11yValue({ min: 0, max: PERCENT, now: Math.round(value * PERCENT), text: valueText })}
        accessibilityActions={[{ name: "increment" }, { name: "decrement" }]}
        onAccessibilityAction={(e) => {
          if (e.nativeEvent.actionName === "increment") step(STEP);
          else if (e.nativeEvent.actionName === "decrement") step(-STEP);
        }}
        {...webKeyProps}
      >
        <View style={[styles.track, { height: TRACK_H * scale }]} {...a11yHidden()}>
          <View style={styles.clip}>
            <Animated.View style={[styles.fill, fillStyle]} />
          </View>
        </View>
        <Animated.View style={[styles.thumb, { width: thumb, height: thumb }, thumbStyle]} {...a11yHidden()} />
      </View>
    </GestureDetector>
  );
}

const styles = StyleSheet.create({
  container: {
    justifyContent: "center",
  },
  disabled: { opacity: DISABLED_OPACITY },
  track: {
    borderRadius: Radius.full,
    ...Surface.sunk,
  },
  /** Apart from the shadow over it (components/parts/Frame.tsx). */
  clip: { flex: 1, borderRadius: Radius.full, overflow: "hidden" },
  fill: {
    flex: 1,
    borderRadius: Radius.full,
    backgroundColor: Enamel.gold.face,
    transformOrigin: "left",
  },
  thumb: {
    position: "absolute",
    borderRadius: Radius.full,
    ...Surface.ivory,
  },
});
