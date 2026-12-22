import { useEffect } from "react";
import { BackHandler, Platform } from "react-native";

/**
 * Closes on Escape, but only when nothing sits above the layer already — a
 * react-native-web Modal (the exit confirmation) wires its own Escape
 * handler onto itself while `active`, and both listeners otherwise fire on
 * the same keypress, closing the confirmation *and* the layer behind it in
 * one tap of a key the player only meant for the dialog on top.
 */
export function useEscapeToClose(onEscape: () => void) {
  useEffect(() => {
    if (typeof document === "undefined") return;
    const handler = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (document.querySelector('[role="dialog"][aria-modal="true"]')) return;
      onEscape();
    };
    document.addEventListener("keyup", handler);
    return () => document.removeEventListener("keyup", handler);
  }, [onEscape]);
}

/**
 * Android's back gesture is the system's own "dismiss what is on top", which a
 * React Native Modal answers for free. A layer that is not one has to answer it,
 * or the gesture reaches the router and pops the whole game screen out from behind
 * something the player only meant to close.
 */
export function useBackToClose(onBack: () => void) {
  useEffect(() => {
    if (Platform.OS !== "android") return;
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      onBack();
      return true;
    });
    return () => sub.remove();
  }, [onBack]);
}
