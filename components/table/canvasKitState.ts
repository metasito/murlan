export type CanvasKitStatus = "unknown" | "loaded" | "failed";

let status: CanvasKitStatus = "unknown";
const listeners = new Set<() => void>();

/** The result of `canvasKitLoads`, readable without importing CanvasKit. The boundary writes it as loads answer; `Felt` writes `failed` when the Skia chunk throws. */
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
