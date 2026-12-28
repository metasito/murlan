import { useSyncExternalStore } from "react";
import { Platform } from "react-native";
import type { HomeMode } from "@/components/homeMenuModel";
import { DIAGNOSTICS } from "@/lib/diagnostics";
import { E2E_FAST, e2e } from "@/lib/e2eConfig";

/** `covered`: home stands ready under the opening. `reveal`: it deals itself out, and the logo is on its way there. */
export type OpeningStage = "covered" | "reveal" | "done";

interface Opening {
  stage: OpeningStage;
  /** The room home will be found in, so the opening ends in that one. */
  room: HomeMode;
}

let now: Opening = { stage: "done", room: "online" };
let begun = false;
const listeners = new Set<() => void>();

function set(next: Partial<Opening>): void {
  now = { ...now, ...next };
  listeners.forEach((fn) => fn());
}

const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
};
const read = () => now;

export const useOpening = (): Opening => useSyncExternalStore(subscribe, read, read);
export const setOpeningStage = (stage: OpeningStage): void => {
  if (now.stage !== stage) set({ stage });
};
/** Settles when no opening stands over home any more. */
export const openingOver = (): Promise<void> =>
  new Promise((over) => {
    const leave = subscribe(() => {
      if (now.stage !== "done") return;
      leave();
      over();
    });
  });
export const setOpeningRoom = (room: HomeMode): void => {
  if (now.room !== room) set({ room });
};

/** A page read again, or come back to, is not a launch. */
function returning(): boolean {
  if (Platform.OS !== "web") return false;
  const [entry] = performance.getEntriesByType("navigation") as PerformanceNavigationTiming[];
  return entry !== undefined && entry.type !== "navigate";
}

/** Whether an app started here opens with the logo. */
export const opensAt = (pathname: string): boolean => !(pathname !== "/" || DIAGNOSTICS || (E2E_FAST && !e2e.opening) || returning());

/**
 * Whether this launch opens with the logo: once, and only when the app starts at home. To be called
 * before home first renders, which then stands undealt from its first frame.
 */
export function beginOpening(pathname: string): boolean {
  if (begun) return false;
  begun = true;
  if (!opensAt(pathname)) return false;
  now = { ...now, stage: "covered" };
  return true;
}
