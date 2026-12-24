import { useEffect } from "react";
import { Platform } from "react-native";

/** The last is the one on the screen: a page opened over another guards its own. */
const guards: (() => void)[] = [];
let returning = false;

// Listeners on the window run in the order they were added, whatever phase they ask for, and expo-router's
// own answers back with a root RESET that drops the screen without beforeRemove ever reaching it. The
// app's entry (index.ts) loads this module, and so adds this one, first.
if (Platform.OS === "web" && typeof globalThis.addEventListener === "function") {
  globalThis.addEventListener("popstate", (event) => {
    const onBack = guards[guards.length - 1];
    if (!onBack) {
      returning = false;
      return;
    }
    event.stopImmediatePropagation();
    if (returning) {
      returning = false;
      return;
    }
    returning = true;
    globalThis.history.forward();
    onBack();
  });
}

/**
 * While `active`, the browser's back keeps the screen and its URL and calls `onBackPressed`
 * instead; the router never hears it.
 */
export function useBrowserBackGuard(active: boolean, onBackPressed: () => void): void {
  useEffect(() => {
    if (!active) return;
    guards.push(onBackPressed);
    return () => {
      guards.splice(guards.indexOf(onBackPressed), 1);
    };
  }, [active, onBackPressed]);
}
