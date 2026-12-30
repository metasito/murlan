import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Platform, View, StyleSheet, useWindowDimensions, type LayoutChangeEvent, type ViewStyle } from "react-native";
import * as ScreenOrientation from "expo-screen-orientation";
import { useIsFocused, type NativeStackNavigationProp } from "expo-router";
import { NavigationContext, type ParamListBase } from "expo-router/react-navigation";
import nativeOrientation from "@/modules/murlan-orientation";
import { useOrientationRows } from "@/lib/diagnostics";
import { leaveHidden, rememberFocus } from "@/lib/focus";
import { Colors } from "@/lib/theme";

const RELOCK_MS = 1000;

const lockLandscape = () => {
  ScreenOrientation.lockAsync(ScreenOrientation.OrientationLock.LANDSCAPE).catch(() => {});
  nativeOrientation?.holdLandscape().catch(() => {});
};

/**
 * What stands between a player holding the table upright and a landscape one: nothing, the system
 * is already turning it (`wait`); one tap, which a browser demands before it lets a page turn the
 * screen (`turn`); their own hands, in a browser that never does (`unlock`); or a window to widen.
 */
export type LandscapeHelp = "wait" | "turn" | "unlock" | "widen";

export function landscapeHelp(): LandscapeHelp {
  // An iPad's window can be resized upright, and holding landscape does not widen it (ADR-0034).
  if (Platform.OS === "ios" && Platform.isPad) return "widen";
  if (Platform.OS !== "web") return "wait";
  if (!window.matchMedia("(pointer: coarse)").matches) return "widen";
  return document.fullscreenEnabled && "lock" in (window.screen.orientation ?? {}) ? "turn" : "unlock";
}

/** Safari itself and no browser or in-app page built on it, whose agents put a name of their own around this. */
const IPHONE_SAFARI = /\(iPhone;.* Version\/\S+ Mobile\/\S+ Safari\/\S+$/;

/** Whether a player loses the browser's bars only by adding the page to the Home Screen, and has not yet. */
export function gainsFromHomeScreen(): boolean {
  return Platform.OS === "web" && IPHONE_SAFARI.test(navigator.userAgent) && !(navigator as { standalone?: boolean }).standalone;
}

let tookFullscreen = false;

const leaveFullscreen = () => {
  if (!tookFullscreen) return;
  tookFullscreen = false;
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
};

/** Turns the screen from a tap on web, where only a fullscreen page may; false where the browser refused. */
export async function turnToLandscape(): Promise<boolean> {
  try {
    await document.documentElement.requestFullscreen({ navigationUI: "hide" });
    tookFullscreen = true;
    await ScreenOrientation.lockAsync(ScreenOrientation.OrientationLock.LANDSCAPE);
    return true;
  } catch {
    leaveFullscreen();
    return false;
  }
}

/** The phone app is landscape on every screen. A browser is held only by the table, which is let to by a tap. */
export function useLandscapeApp(): void {
  useEffect(() => {
    if (Platform.OS !== "web") lockLandscape();
  }, []);
}

/**
 * Keeps the table in landscape while mounted; in a browser it lets go on unmount. Read from the navigator
 * above it, if any; a rejected lock or release is swallowed, since fast game -> menu -> game
 * navigation makes them cancel each other and an unhandled rejection is fatal on device.
 */
export function useLandscapeLock(): void {
  const navigation = useContext(NavigationContext) as NativeStackNavigationProp<ParamListBase> | undefined;
  const { width, height } = useOrientedWindow();
  useOrientationRows(width, height);
  useEffect(
    () => () => {
      if (Platform.OS !== "web") return;
      ScreenOrientation.unlockAsync().catch(() => {});
      leaveFullscreen();
    },
    []
  );
  // A portrait-only lock from UIKit can land after ours with no rotation to report
  // it, so an upright window keeps re-asking until it turns (#1378).
  const upright = width < height;
  useEffect(() => {
    lockLandscape();
    if (!upright) return;
    const relock = setInterval(lockLandscape, RELOCK_MS);
    return () => clearInterval(relock);
  }, [upright]);
  // UIKit pins the scene to its current orientation for an animated screen
  // transition, overriding a lock that lands inside it (#1211).
  useEffect(
    () =>
      navigation?.addListener("transitionEnd", (e) => {
        if (!e.data.closing) lockLandscape();
      }),
    [navigation]
  );
}

const { Orientation } = ScreenOrientation;
const portraitOf = (o: ScreenOrientation.Orientation) =>
  o === Orientation.PORTRAIT_UP || o === Orientation.PORTRAIT_DOWN
    ? true
    : o === Orientation.LANDSCAPE_LEFT || o === Orientation.LANDSCAPE_RIGHT
      ? false
      : null;

/**
 * Portrait only while the measured window is portrait and, on iOS, UIKit has
 * not reported landscape. Either source can go stale (#1378): the measurement
 * behind a presented modal, and expo-screen-orientation's report, which is
 * cached from rotation-completion callbacks that interrupted rotations reorder.
 */
export function usePortraitInterface(): boolean {
  const { width, height } = useOrientedWindow();
  const [reported, setReported] = useState<boolean | null>(null);
  useEffect(() => {
    if (Platform.OS !== "ios") return;
    let heard = false;
    const report = (o: ScreenOrientation.Orientation) => {
      const portrait = portraitOf(o);
      if (portrait !== null) setReported(portrait);
    };
    ScreenOrientation.getOrientationAsync().then((o) => heard || report(o), () => {});
    const sub = ScreenOrientation.addOrientationChangeListener((e) => {
      heard = true;
      report(e.orientationInfo.orientation);
    });
    return () => sub.remove();
  }, []);
  return width < height && reported !== false;
}

type WindowSize = { width: number; height: number };

/**
 * `null` until a provider is mounted above — a component under test in
 * isolation, most often — falls back to the window instead.
 */
const OrientationContext = createContext<WindowSize | null>(null);

/**
 * Seeds its first render with the enclosing provider's value, or with
 * `useWindowDimensions()` when it is the outermost, then overrides it with
 * what its own view measures: the app's root, or a modal's, whose native
 * window the root view behind it can measure stale while it is up (#1378).
 *
 * `Dimensions.get('window')` — what `useWindowDimensions()` reads — is a
 * value iOS hands the bridge once at launch and only replaces on a genuine
 * rotation; on a cold start it can hand over the wrong orientation, and
 * nothing corrects it until the player rotates the device (#819). A
 * `View`'s `onLayout` is not that cache: it is Yoga's own read of the frame
 * actually on screen, so it carries the true orientation from the first
 * layout pass regardless of what the bridge handed over.
 */
export function OrientationProvider({ children, testID = "orientation-root" }: { children: ReactNode; testID?: string }) {
  const fallback = useWindowDimensions();
  const enclosing = useContext(OrientationContext);
  const [measured, setMeasured] = useState<WindowSize | null>(null);

  const onLayout = (e: LayoutChangeEvent) => {
    const { width, height } = e.nativeEvent.layout;
    setMeasured((prev) =>
      prev?.width === width && prev?.height === height ? prev : { width, height }
    );
  };

  return (
    <View testID={testID} style={styles.fill} onLayout={onLayout}>
      <OrientationContext.Provider value={measured ?? enclosing ?? fallback}>
        {children}
      </OrientationContext.Provider>
    </View>
  );
}

const styles = StyleSheet.create({ fill: { flex: 1 }, zoomed: { flex: 1, pointerEvents: "box-none" } });

/** The window a menu is designed for at most: past it on both sides, a browser draws the menu larger rather than emptier. Web only: a tablet app is held as near as a phone. */
const MENU_WINDOW: WindowSize = { width: 1152, height: 720 };
/** The same for a page of one slab, whose words fill a phone: from here on it grows with the window, as a room does. Lying down, and turned for upright. */
const PAGE_WINDOW: WindowSize = { width: 844, height: 560 };
const MAX_ZOOM = 2;

export function windowZoom({ width, height }: WindowSize, page = false): number {
  if (Platform.OS !== "web") return 1;
  const { width: long, height: short } = PAGE_WINDOW;
  const drawn = !page ? MENU_WINDOW : width > height ? PAGE_WINDOW : { width: short, height: long };
  return Math.min(MAX_ZOOM, Math.max(1, Math.min(width / drawn.width, height / drawn.height)));
}

const ZoomContext = createContext(1);

/** `zoom` is a browser's, and no React Native type names it. */
export const zoomed = (zoom: number): ViewStyle | undefined => (zoom === 1 ? undefined : ({ zoom } as ViewStyle));

/** How many of the window's points one point here is drawn over: what a drag measured in the window's is divided by. */
export const useZoom = (): number => useContext(ZoomContext);

/** The window as a screen that is not drawn larger with it sees it, a table's: in a menu `useOrientedWindow` is the smaller one the menu is laid out in. */
export function useWholeWindow(): WindowSize {
  const { width, height } = useOrientedWindow();
  const zoom = useZoom();
  return { width: width * zoom, height: height * zoom };
}

/** Draws what it holds larger in a window past `MENU_WINDOW`, or `PAGE_WINDOW` for a `page`, and tells it the window is that much smaller. */
export function WindowZoom({ page = false, children }: { page?: boolean; children: ReactNode }) {
  const window = useOrientedWindow();
  if (Platform.OS !== "web") return children;
  const zoom = windowZoom(window, page);
  return (
    <ZoomContext.Provider value={zoom}>
      <OrientationContext.Provider value={{ width: window.width / zoom, height: window.height / zoom }}>
        <View style={[styles.zoomed, zoomed(zoom)]}>{children}</View>
      </OrientationContext.Provider>
    </ZoomContext.Provider>
  );
}

/** Screens that size themselves to the window, or hold a navigator whose screens do. */
const OWN_SIZE = new Set(["(online)", "game", "replay", "capture", "bench"]);

/** The screens of one slab (components/MenuLayout.tsx). */
const PAGES = new Set(["auth", "recover", "verify-email", "profile", "rules", "settings", "tutorial", "+not-found", "friends", "history", "leaderboard"]);

/** The navigator hides a page laid behind another from a screen reader, and leaves the key that led on focused in it: that is let go of, and focused again once the page is back. */
function LaidBehind({ children }: { children: ReactNode }) {
  const inFront = useIsFocused();
  const comesBack = useRef<ReturnType<typeof rememberFocus>>(undefined);
  useLayoutEffect(() => {
    if (inFront) return comesBack.current?.();
    comesBack.current = rememberFocus();
    leaveHidden();
  }, [inFront]);
  return children;
}

/** Every stack's pages: one fades out to the night, and the next in from it. */
export const SCREENS = { headerShown: false, animation: "fade", contentStyle: { backgroundColor: Colors.backdropFoot } } as const;
/** The same under reduced motion: the next is simply there. */
export const STILL_SCREENS = { ...SCREENS, animation: "none" } as const;

/** A navigator's `screenLayout`: every menu through `WindowZoom`. */
export function zoomedScreen({ route, children }: { route: { name: string }; children: ReactNode }) {
  return <LaidBehind>{OWN_SIZE.has(route.name) ? children : <WindowZoom page={PAGES.has(route.name)}>{children}</WindowZoom>}</LaidBehind>;
}

/**
 * The window's own size — the provider's measured value once mounted, the
 * raw window before that or with no provider above. Every consumer of
 * `useIsLandscape()` that also needs the raw dimensions reads them from
 * here rather than calling `useWindowDimensions()` a second time: two reads
 * can each self-correct on its own schedule, and the gap between them is a
 * boolean and a set of numbers describing different moments (#821).
 */
export function useOrientedWindow(): WindowSize {
  const ctx = useContext(OrientationContext);
  // Called unconditionally, so this hook's own order never depends on
  // whether a provider happens to be mounted above it.
  const fallback = useWindowDimensions();
  return ctx ?? fallback;
}

/** How large the player has text set, 1 as drawn. React Native Web has it at 1 always: a browser enlarges its whole page. */
export const useFontScale = (): number => useWindowDimensions().fontScale;

/** Whether the window is wider than it is tall. */
export function useIsLandscape(): boolean {
  const { width, height } = useOrientedWindow();
  return width > height;
}
