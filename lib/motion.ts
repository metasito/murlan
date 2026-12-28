import { useEffect, useMemo, useRef, useState } from "react";
import { AppState, Platform, type ViewStyle } from "react-native";
import {
  cancelAnimation,
  cubicBezier,
  type CSSAnimationKeyframes,
  useFrameCallback,
  useSharedValue,
  withRepeat,
  type FrameCallback,
  type FrameInfo,
  type SharedValue,
} from "react-native-reanimated";
import { isRNRuntime, scheduleOnRN } from "react-native-worklets";
import { usePrefersReducedMotion } from "@/lib/accessibility";

/** A shared value whose animation stops with the component: Reanimated keeps driving one past unmount. */
export function useOwnedValue<T>(initial: T): SharedValue<T> {
  const value = useSharedValue(initial);
  useEffect(() => () => cancelAnimation(value), [value]);
  return value;
}

/** Penner's easeInOutSine as a bezier: within 0.0175 of the move from `Easing.inOut(Easing.sin)`. */
export const SINE_EASE = cubicBezier(0.445, 0.05, 0.55, 0.95);

/** A keyframe set that goes `from` to `to` and back on `SINE_EASE`: one loop is there and back, so it needs no reversed direction. */
export function thereAndBack(from: ViewStyle, to: ViewStyle): CSSAnimationKeyframes {
  return {
    "0%": { ...from, animationTimingFunction: SINE_EASE },
    "50%": { ...to, animationTimingFunction: SINE_EASE },
    "100%": from,
  } as CSSAnimationKeyframes;
}

export interface AmbientSpec {
  /** Opacity or transform keyframes; a module constant, so the engine registers them once. */
  keyframes: CSSAnimationKeyframes;
  /** One pass, in milliseconds. */
  duration: number;
  /** A negative delay starts the loop that far into its pass. */
  delay?: number;
}

/**
 * An endless loop of opacity or transform keyframes, as the style that runs it: a CSS animation on web, Reanimated's
 * C++ engine on native, neither on the JS or UI thread per frame. A style the caller wears on an `Animated.View`.
 */
function ambient({ keyframes, duration, delay = 0 }: AmbientSpec): ViewStyle {
  return {
    animationName: keyframes,
    animationDuration: `${duration}ms`,
    animationIterationCount: "infinite",
    animationTimingFunction: "linear",
    animationDelay: `${delay}ms`,
  } as ViewStyle;
}

/** `ambient` while `spec` is given and the player has not asked for less motion; undefined otherwise, and the view rests at its own style. */
export function useAmbient(spec: AmbientSpec | null): ViewStyle | undefined {
  const reduceMotion = usePrefersReducedMotion();
  const on = spec !== null && !reduceMotion;
  const keyframes = spec?.keyframes;
  const duration = spec?.duration;
  const delay = spec?.delay;
  return useMemo(
    () => (on && keyframes !== undefined && duration !== undefined ? ambient({ keyframes, duration, delay }) : undefined),
    [on, keyframes, duration, delay]
  );
}

/** `cycle` run `times` times, or null under once: `withRepeat` reads a count of 0 as forever. */
export function repeatTimes(cycle: number, times: number, reverse = false): number | null {
  return times >= 1 ? withRepeat(cycle, times, reverse) : null;
}

const WEB = Platform.OS === "web";

const LIFTED = { willChange: "transform, opacity" } as ViewStyle;
const LAID_DOWN = { willChange: "auto" } as ViewStyle;
const AS_IT_IS: ViewStyle = {};
const UNPAINTED = { opacity: 0, visibility: "hidden" };

/** `share` in so many even steps, exactly 0 and 1 at its ends: a slow end of a move writes its view at every frame for what nobody sees. */
export function inSteps(share: number, steps: number): number {
  "worklet";
  return Math.round(share * steps) / steps;
}

/** How a light comes and goes: no nearer than a sixteenth of it, which is less than its own quick middle takes at a frame. */
export function lightInSteps(level: number): number {
  "worklet";
  return inSteps(level, 16);
}

/** `share` of a move of `reach` points, by thirds of a point: a pixel of the densest phones. */
export function inPixels(share: number, reach: number): number {
  "worklet";
  return inSteps(share, Math.max(1, Math.ceil(reach * 3)));
}

/** The same for a view drawn `scale` times as large, whose furthest point lies `half` points from what it grows about. */
export function scaleInPixels(scale: number, half: number): number {
  "worklet";
  return 1 + inSteps(scale - 1, half * 3);
}

/** A share of the way that is neither end of it. */
export function underway(share: number): boolean {
  "worklet";
  return share > 0 && share < 1;
}

/**
 * Spread into the animated style that moves a view: while `moving`, a browser keeps it as a picture of its own and only places that
 * anew, where it would redraw the page around it at every frame. It has to come false once the view has settled: the picture holds
 * its whole box at the screen's density, and what is painted over it is lifted into another. For a move of ten frames or more. An app's
 * views are pictures already. `web` is a parameter for the tests.
 */
export function ownLayer(moving: boolean, web?: boolean): ViewStyle {
  "worklet";
  if (!(web ?? WEB)) return AS_IT_IS;
  return moving ? LIFTED : LAID_DOWN;
}

/**
 * How a light or a shade that is always there is written while it is faded: at 0 a browser would still paint it whole, under every card
 * that moves over it, which an app does not. `web` is a parameter for the tests.
 */
export function faded(opacity: number, web?: boolean): { opacity: number } {
  "worklet";
  if (!(web ?? WEB)) return { opacity };
  const shown = { opacity, visibility: "inherit" };
  return opacity > 0 ? shown : UNPAINTED;
}

/**
 * A frame callback that runs only while it has something to move: `step` returns whether it does, and the callback is
 * released the frame it says no. The returned `wake` registers it again and may be called from either thread, after
 * the write that gave `step` something to do. From the JS thread it always registers: its write to `dirty` is queued
 * behind that one, and a frame settling meanwhile must not be left to win. `awake` is whether it runs from mount.
 */
export function useDuring(step: (frame: FrameInfo) => boolean, awake = false): () => void {
  const dirty = useSharedValue(awake);
  const releasing = useSharedValue(false);
  const epoch = useSharedValue(0);
  const span = useSharedValue<number | null>(null);
  const controller = useRef<FrameCallback | null>(null);
  // A wake that lands between a frame saying no and the release reaching here must win, though that frame's own write to `dirty` may land after the wake's: `seen` is the epoch the frame began in.
  const [release] = useState(() => (seen: number) => {
    releasing.value = false;
    if (!dirty.value && epoch.value === seen) controller.current?.setActive(false);
  });
  const [arm] = useState(() => () => controller.current?.setActive(true));
  const [tick] = useState(() => (frame: FrameInfo) => {
    "worklet";
    const seen = epoch.value;
    // A woken callback's first frame has no previous one; an always-on callback would have had a frame's span.
    const gap = frame.timeSincePreviousFrame;
    if (gap !== null) span.value = gap;
    else if (span.value !== null) frame = { ...frame, timeSincePreviousFrame: span.value };
    const more = step(frame);
    // Web runs mappers on a frame request of their own, which a callback woken after it follows: without this, what it wrote is drawn a frame late.
    if (WEB) (globalThis as { __mapperRun?: () => void }).__mapperRun?.();
    if (more) return;
    dirty.value = false;
    if (releasing.value) return;
    releasing.value = true;
    scheduleOnRN(release, seen);
  });
  const [wake] = useState(() => () => {
    "worklet";
    epoch.value += 1;
    if (!isRNRuntime() && dirty.value) return;
    dirty.value = true;
    if (isRNRuntime()) arm();
    else scheduleOnRN(arm);
  });
  const frames = useFrameCallback(tick, awake);
  useEffect(() => {
    controller.current = frames;
  }, [frames]);
  return wake;
}

/** No frames are drawn: a hidden page (react-native-web maps visibility here) or a backgrounded app. */
export const inBackground = () => AppState.currentState === "background";

/** When a change happened, on the clock `startOf` reads, taken on the JS thread; `Infinity` while no frames are drawn, so the first frame back starts the motion rather than finding it half over. */
export const stampChange = () => (inBackground() ? Infinity : performance.now());


/**
 * When a motion that began at `at` (`stampChange`) starts, given its first frame's timestamp. Web hands a woken frame
 * callback its first frame two frames late, so it runs on the change's clock; native starts on the first drawn frame, so a
 * mount hitch is not taken out of the motion. `web` defaults to `Platform.OS === "web"` and is a parameter for the tests.
 */
export function startOf(frameTimestamp: number, at: number, web?: boolean): number {
  "worklet";
  return (web ?? WEB) ? Math.min(frameTimestamp, at) : frameTimestamp;
}
