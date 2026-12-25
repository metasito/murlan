import { useEffect, useId, useSyncExternalStore } from "react";
import { useAnimatedStyle, withTiming } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { bannerTop } from "@/components/tableFrame";
import { tableLayout } from "@/components/tableLayout";
import { usePrefersReducedMotion } from "@/lib/accessibility";
import { useOrientedWindow, useZoom, windowZoom } from "@/lib/device/orientation";
import { useOwnedValue } from "@/lib/motion";
import { Motion, SCREEN_HEADER_H, Spacing, TOUCH_TARGET_MIN } from "@/lib/theme";

/** What a banner floats over: the table's felt, or any other screen, where it takes the place of that screen's name. */
export type BannerOver = "table" | "name";

/** The room a screen's name has, from the end of the way back to whatever stands at the row's far end, and its middle's height. */
export interface NamePlace {
  left: number;
  width: number;
  middle: number;
  /** How much of that the name itself takes, where it leaves the rest free. */
  taken?: number;
  /** How large the row is drawn. */
  k?: number;
}

const EDGE = Spacing.cosy;
const GAP = Spacing.sm;
/** Beside a name there is a place for a notice where it has at least this. */
const BESIDE_LEAST = 240;

const watchers = new Set<() => void>();
const tell = () => watchers.forEach((w) => w());
const watch = (w: () => void) => {
  watchers.add(w);
  return () => {
    watchers.delete(w);
  };
};

/** In the window's points. The last to come is in front: a page inside a Modal over the screen that opened it. */
const names = new Map<string, Required<NamePlace> & { zoom: number }>();
let notices = 0;
const front = () => [...names.values()].at(-1);
const noticed = () => notices > 0;

/** A screen in front says where its name stands. The style lets the name give way while a banner is there. */
export function useNamePlace(inFront: boolean, { left, width, middle, taken = width, k = 1 }: NamePlace) {
  const id = useId();
  const zoom = useZoom();
  useEffect(() => {
    if (!inFront) return;
    // A place that changes keeps its turn in the map.
    names.set(id, { left: left * zoom, width: width * zoom, middle: middle * zoom, taken: taken * zoom, k, zoom });
    tell();
  }, [id, inFront, k, left, middle, taken, width, zoom]);
  useEffect(() => {
    if (!inFront) return;
    return () => {
      names.delete(id);
      tell();
    };
  }, [id, inFront]);
  const away = useSyncExternalStore(watch, noticed, noticed);
  const reduceMotion = usePrefersReducedMotion();
  const seen = useOwnedValue(away ? 0 : 1);
  useEffect(() => {
    seen.set(withTiming(away ? 0 : 1, { duration: reduceMotion ? 0 : Motion.duration.tap }));
  }, [away, reduceMotion, seen]);
  return useAnimatedStyle(() => ({ opacity: seen.get() }));
}

/** While `up`, the names of the screens give way. */
export function useTakesNamePlace(up: boolean) {
  useEffect(() => {
    if (!up) return;
    notices += 1;
    tell();
    return () => {
      notices -= 1;
      tell();
    };
  }, [up]);
}

/**
 * The box a banner hangs in, and how large it is drawn: over the table under its chips, and everywhere else where the
 * name of the screen stands: `beside` it, or where that leaves too little, in its place. The way back, what is at the row's
 * far end and all that is under it stay clear.
 */
export function useBannerPlace(over: BannerOver): { box: { left: number; top: number; width: number; minHeight?: number }; zoom: number; beside: boolean } {
  const window = useOrientedWindow();
  const insets = useSafeAreaInsets();
  const mine = useZoom();
  const name = useSyncExternalStore(watch, front, front);
  if (over === "table") {
    const layout = window.width > window.height ? tableLayout({ ...window, insets }) : null;
    return { box: { left: EDGE, top: bannerTop(layout, insets.top) + GAP, width: window.width - 2 * EDGE }, zoom: windowZoom(window), beside: false };
  }
  const top = insets.top + Spacing.xs;
  if (!name) {
    const left = insets.left + EDGE + TOUCH_TARGET_MIN + GAP;
    return { box: { left, top, width: window.width - left - insets.right - EDGE, minHeight: SCREEN_HEADER_H }, zoom: 1, beside: false };
  }
  const { left, width, middle, taken, k, zoom } = name;
  const large = Math.max(1, k) * zoom;
  const clear = taken + 2 * GAP * large;
  const beside = width - clear >= BESIDE_LEAST * large;
  const from = beside ? clear : 0;
  return { box: { left: (left + from) / mine, top, width: (width - from) / mine, minHeight: Math.max(TOUCH_TARGET_MIN, 2 * (middle / mine - top)) }, zoom: large / mine, beside };
}
