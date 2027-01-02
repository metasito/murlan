import { Platform, type TextStyle, type ViewStyle } from "react-native";

/**
 * Web only: `hidden` still leaves a scrollable box, which the browser scrolls a focused card into
 * view in, sliding what it clips off the screen; `clip` clips without one. Native has no such box
 * and does not know the value, nor do React Native's types.
 */
export const clipOverflow: ViewStyle | null =
  Platform.OS === "web" ? ({ overflow: "clip" } as unknown as ViewStyle) : null;

/** A sentence's lines as long as each other, so that no word is left alone on the last; Android has it from `textBreakStrategy`. */
export const evenLines: TextStyle | null =
  Platform.OS === "web" ? ({ textWrap: "balance" } as unknown as TextStyle) : null;

/**
 * iOS hosts a view's `filter` in SwiftUI: `grayscale()` draws only through the filters
 * `plugins/withSwiftUIFilters.js` turns on, and `brightness()` as a blend that cannot see a Skia
 * canvas, so there the greying is drawn by other means.
 */
export const viewFilterGrey = Platform.OS !== "ios";

/** No iPad vibrates, and the app on a Mac or a Vision Pro calls itself one. */
export const hapticsAvailable = Platform.OS !== "web" && !(Platform.OS === "ios" && Platform.isPad);

/** The system's own highlight under a trackpad's pointer, and under the eyes on Vision Pro, which a custom view gets no other way. */
export const pointerHover: ViewStyle | null = Platform.OS === "ios" && Platform.isPad ? { cursor: "pointer" } : null;

/**
 * A Reanimated worklet hook's dependency list, which it reads on web alone: there no Babel plugin gives
 * the worklet a closure to key on. On native it keys on that closure, and warns when handed a list.
 */
export const webDeps = (deps: unknown[]): unknown[] | undefined => (Platform.OS === "web" ? deps : undefined);

/** Words set as `faceWordsWidth` prices them, glyph by glyph: kerned, a pill drawn at its price would shrink once measured. */
export const UNKERNED = Platform.OS === "web" ? ({ fontKerning: "none" } as unknown as TextStyle) : null;

/** Web only: what scrolls goes out of sight over these many points at its head and foot, whatever it stands on. Native has no mask to do it with, and cuts it. */
export const fadedEdges = (head: number, foot: number): ViewStyle | null =>
  Platform.OS === "web" && (head > 0 || foot > 0)
    ? ({ maskImage: `linear-gradient(transparent, #000 ${head}px, #000 calc(100% - ${foot}px), transparent)` } as unknown as ViewStyle)
    : null;

/**
 * Web only, on a thing in a scroller that holds what can be focused: the browser leaves a focused key where it is once
 * 32 points of it show, so a player who tabs along would be on half a key.
 */
export const wholeOnFocus: object | null =
  Platform.OS === "web" ? { onFocus: (e: { currentTarget: Element }) => e.currentTarget.scrollIntoView({ block: "nearest", inline: "nearest" }) } : null;
