import { useEffect, useState } from "react";
import { Platform } from "react-native";
import { useNavigation } from "expo-router";

/**
 * Whether another screen lies over this one. On a phone the focus goes some frames before the new screen is
 * drawn, and what is changed in them is seen; a page draws both at once and has no such event.
 */
export function useCovered(focused: boolean): boolean {
  const navigation = useNavigation();
  const [covered, setCovered] = useState(false);
  useEffect(
    () =>
      navigation.addListener("transitionEnd" as never, ((e: { data?: { closing?: boolean } }) => {
        if (e.data?.closing) setCovered(true);
      }) as never),
    [navigation]
  );
  if (focused && covered) setCovered(false);
  return !focused && (covered || Platform.OS === "web");
}
