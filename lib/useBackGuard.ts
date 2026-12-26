import { useCallback, useEffect, useRef } from "react";
import { BackHandler, Platform } from "react-native";
import { usePreventRemove } from "expo-router/react-navigation";
import { useBrowserBackGuard } from "@/lib/browserBack";

/**
 * Android's back gesture is the system's own "dismiss what is on top", which a
 * React Native Modal answers for free. A layer that is not one has to answer it,
 * or the gesture reaches the router and pops the whole game screen out from behind
 * something the player only meant to close.
 */
export function useBackToClose(onBack: () => void, active = true): void {
  // Android asks the newest listener first: one added again for a new callback would climb over a layer opened since.
  const latest = useRef(onBack);
  useEffect(() => {
    latest.current = onBack;
  }, [onBack]);
  useEffect(() => {
    if (Platform.OS !== "android" || !active) return;
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      latest.current();
      return true;
    });
    return () => sub.remove();
  }, [active]);
}

/** While `active`, the browser's back and Android's call `onBack`, for what is not a screen of the navigator's. */
export function useSystemBack(active: boolean, onBack: () => void): void {
  useBrowserBackGuard(active, onBack);
  useBackToClose(onBack, active);
}

/** While `active`, every way back (stack pop, browser back, Android back) calls `onBackPressed` instead. */
export function useBackGuard(active: boolean, onBackPressed: () => void): void {
  const latest = useRef(onBackPressed);
  useEffect(() => {
    latest.current = onBackPressed;
  }, [onBackPressed]);
  const back = useCallback(() => latest.current(), []);
  usePreventRemove(active, back);
  useSystemBack(active, back);
}
