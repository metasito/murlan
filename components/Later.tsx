import { useDeferredValue, type ReactNode } from "react";

/** What may follow a frame or two behind the rest: drawn in slices between frames, never in the commit a move waits for. */
export function Later({ children }: { children: ReactNode }) {
  return useDeferredValue(children);
}
