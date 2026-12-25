import { useState } from "react";
import { useIsFocused } from "expo-router";

/** The settings over a screen: they stand there again when the player comes back from what was opened out of them. */
export function useSettingsDoor() {
  const [door, setDoor] = useState<"shut" | "open" | "left">("shut");
  const focused = useIsFocused();
  const [seen, setSeen] = useState(focused);
  if (seen !== focused) {
    setSeen(focused);
    if (focused && door === "left") setDoor("open");
  }
  return {
    /** Whether they are to be there at all, seen or not: what is shown in them stays as it was left. */
    asked: door !== "shut",
    visible: door === "open",
    open: () => setDoor("open"),
    shut: () => setDoor("shut"),
    leave: () => setDoor("left"),
  };
}
