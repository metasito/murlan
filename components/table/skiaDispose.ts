import { Platform } from "react-native";
import { scheduleOnUI } from "react-native-worklets";

// CanvasKit frees nothing itself; on native the host object's finalizer does.
export const DISPOSE_PATHS = Platform.OS === "web";

/**
 * On web `stopMapper` waits on the UI queue, and Skia's reconciler commits a canvas's new children
 * in a microtask, after the passive effects that free what the old ones drew: its redraw stops the
 * old drawing behind a job those effects queued. The dispose goes to the back of the queue a second
 * time, behind that stop.
 */
export function disposeAfterReactions(dispose: () => void) {
  if (DISPOSE_PATHS) scheduleOnUI(() => scheduleOnUI(dispose));
}
