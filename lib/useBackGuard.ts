import { useCallback, useEffect, useRef } from "react";
import { BackHandler, Platform } from "react-native";
import { usePreventRemove } from "expo-router/react-navigation";
import { useBrowserBackGuard } from "@/lib/browserBack";

/** While `active`, the browser's back and Android's call `onBack`, for what is not a screen of the navigator's. */
export function useSystemBack(active: boolean, onBack: () => void): void {
  useBrowserBackGuard(active, onBack);
  useEffect(() => {
    if (Platform.OS !== "android" || !active) return;
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      onBack();
      return true;
    });
    return () => sub.remove();
  }, [active, onBack]);
}

/** While `active`, every way back (stack pop, browser back, Android back) calls `onBackPressed` instead. */
export function useBackGuard(active: boolean, onBackPressed: () => void): void {
  // Android asks the newest listener first: one added again for a new callback would climb over a layer opened since.
  const latest = useRef(onBackPressed);
  useEffect(() => {
    latest.current = onBackPressed;
  }, [onBackPressed]);
  const back = useCallback(() => latest.current(), []);
  usePreventRemove(active, back);
  useSystemBack(active, back);
}
