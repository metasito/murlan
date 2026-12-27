import { useEffect, useRef } from "react";
import { useEscapeToClose } from "@/components/table/useDismissKeys";
import { focusScreen } from "@/lib/focus";

/** What the keyboard is owed by a full screen: focus as it opens, and Escape for its way back. `stands`: it is the one in front. */
export function useScreenKeys(onBack: () => void, stands: boolean): void {
  useEscapeToClose(onBack, stands);
  const opened = useRef(false);
  useEffect(() => {
    // Come back to, it has focus where it was left (`LaidBehind`, lib/device/orientation.tsx).
    if (!stands || opened.current) return;
    opened.current = true;
    return focusScreen();
  }, [stands]);
}
