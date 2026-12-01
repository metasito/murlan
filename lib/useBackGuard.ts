import { useEffect } from "react";
import { BackHandler, Platform } from "react-native";
import { usePreventRemove } from "expo-router/react-navigation";
import { useBrowserBackGuard } from "@/lib/browserBack";

/** While `active`, every way back (stack pop, browser back, Android back) calls `onBackPressed` instead. */
export function useBackGuard(active: boolean, onBackPressed: () => void): void {
  usePreventRemove(active, onBackPressed);
  useBrowserBackGuard(active, onBackPressed);
  useEffect(() => {
    if (Platform.OS !== "android" || !active) return;
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      onBackPressed();
      return true;
    });
    return () => sub.remove();
  }, [active, onBackPressed]);
}
