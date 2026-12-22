import { Platform } from "react-native";
import { scheduleOnUI } from "react-native-worklets";

// CanvasKit frees nothing itself; on native the host object's finalizer does.
export const DISPOSE_PATHS = Platform.OS === "web";

/**
 * On web `stopMapper` waits on the UI queue, and a passive effect that frees what a mapper draws with may run before the
 * one that stops it, in the same flush. The dispose goes to the back of the queue a second time, behind that stop. An image
 * the canvas's own children draw waits for Skia's commit first (`drawnImages.tsx`).
 */
export function disposeAfterReactions(dispose: () => void) {
  if (DISPOSE_PATHS) scheduleOnUI(() => scheduleOnUI(dispose));
}
