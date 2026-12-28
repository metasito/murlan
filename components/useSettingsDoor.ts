import { startTransition, useEffect, useRef, useState } from "react";
import { useIsFocused, useNavigation } from "expo-router";
import { rememberFocus } from "@/lib/focus";

type Page = "/rules" | "/tutorial" | "/auth";

/** The settings over a screen: they stand there again when the player comes straight back from what was opened out of them. */
export function useSettingsDoor() {
  const [door, setDoor] = useState<"shut" | "open" | Page>("shut");
  const [times, setTimes] = useState(0);
  const navigation = useNavigation();
  const focused = useIsFocused();
  const [seen, setSeen] = useState(focused);
  const left = door !== "shut" && door !== "open";
  if (seen !== focused) {
    setSeen(focused);
    if (focused && left) setDoor("open");
  }
  useEffect(() => {
    if (!left) return;
    // On from that page is not back: whoever comes home from there has left the settings long ago.
    return navigation.addListener("state", ({ data: { state } }) => {
      const { name } = state.routes[state.index];
      if (!navigation.isFocused() && `/${name}` !== door) setDoor("shut");
    });
  }, [door, left, navigation]);
  // Not the modal's own return of focus: opened anew over the screen come back to, it found focus on nothing.
  const openedFrom = useRef<ReturnType<typeof rememberFocus>>(undefined);
  useEffect(() => {
    if (door === "shut") return openedFrom.current?.();
  }, [door]);
  return {
    /** Whether they are to be there at all, seen or not: once opened they stay, for what is said or done after they shut. */
    asked: times > 0,
    /** How often they were opened, to be a key where each time begins anew. */
    times,
    visible: door === "open",
    /** In a transition: the whole sheet drawn at one go holds a slow phone's screen still for several frames. */
    open: () => {
      openedFrom.current = rememberFocus();
      startTransition(() => {
        setTimes((n) => n + 1);
        setDoor("open");
      });
    },
    shut: () => setDoor("shut"),
    leave: (to: Page) => setDoor(to),
  };
}
