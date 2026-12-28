import { useDeferredValue, type ReactNode } from "react";

/** What may follow a frame or two behind the rest: drawn in slices between frames, never in the commit a move waits for. It mounts with the rest unless it is `unseen` there, as anything seen would pop in. */
export function Later({ unseen = false, children }: { unseen?: boolean; children: ReactNode }) {
  return useDeferredValue(children, unseen ? null : undefined);
}

/** What mounts a frame or two behind the rest while it is `unseen`, and from then on keeps up with every move. */
export function MountsLater({ unseen, children }: { unseen: boolean; children: ReactNode }) {
  return useDeferredValue(true, unseen ? false : undefined) && children;
}
