export type CanvasKitStatus = "unknown" | "loaded" | "failed";

let status: CanvasKitStatus = "unknown";
const listeners = new Set<() => void>();

/** The result of `canvasKitLoads`, readable without importing CanvasKit: that boundary writes it, nothing else does. */
export const canvasKitStatus = () => status;
export const setCanvasKitStatus = (next: CanvasKitStatus) => {
  if (next === status) return;
  status = next;
  for (const listener of listeners) listener();
};
export const onCanvasKitStatus = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};
