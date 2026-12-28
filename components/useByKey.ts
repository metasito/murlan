import { useState } from "react";
import { Platform } from "react-native";

/** Whether the element `focus` is spread on holds the keyboard's focus, for one that shows it on a part of itself. */
export function useByKey(): { byKey: boolean; focus: object } {
  const [byKey, set] = useState(false);
  if (Platform.OS !== "web") return { byKey: false, focus: {} };
  return { byKey, focus: { onFocus: (e: { target: Element }) => set(e.target.matches(":focus-visible")), onBlur: () => set(false) } };
}
