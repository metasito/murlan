import { useEffect } from "react";
import { Platform } from "react-native";

/** The last is the one on the screen: a page opened over another guards its own. */
const guards: (() => void)[] = [];
/** Runs out: after the browser's own Forward the step taken here has nowhere to go, and never lands. */
let returningUntil = 0;
/** A step the router takes itself arrives as a popstate too, or never where there is nothing to step to. */
const OWN_STEP_MS = 1000;
let ownStep = 0;

// Listeners on the window run in the order they were added, whatever phase they ask for, and expo-router's
// own answers back with a root RESET that drops the screen without beforeRemove ever reaching it. The
// app's entry (index.ts) loads this module, and so adds this one, first.
if (Platform.OS === "web" && typeof globalThis.addEventListener === "function") {
  const history = globalThis.history;
  const go = history?.go;
  if (go)
    history.go = (delta) => {
      ownStep = Date.now() + OWN_STEP_MS;
      go.call(history, delta);
    };
  globalThis.addEventListener("popstate", (event) => {
    if (Date.now() < ownStep) {
      ownStep = 0;
      return;
    }
    const guard = guards.at(-1);
    const returning = Date.now() < returningUntil;
    if (!returning && !guard) return;
    event.stopImmediatePropagation();
    // Answered only once the way forward has landed: a screen that goes sooner writes its URL over the wrong entry.
    returningUntil = returning ? 0 : Date.now() + OWN_STEP_MS;
    if (returning) guard?.();
    else globalThis.history.forward();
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
