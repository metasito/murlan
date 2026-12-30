import { useSyncExternalStore } from "react";

/** `offline`: still required, and the player chose what needs no server meanwhile. */
type Update = "none" | "required" | "offline";

let update: Update = "none";
const listeners = new Set<() => void>();

function set(next: Update): void {
  update = next;
  listeners.forEach((fn) => fn());
}

/** One-way: nothing short of a reload makes this bundle able to talk to the server again. */
export function requireUpdate(): void {
  if (update === "none") set("required");
}

export function stayOffline(): void {
  if (update === "required") set("offline");
}

function subscribe(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function useUpdateRequired(): Update {
  return useSyncExternalStore(subscribe, () => update);
}
