import { useCallback, useEffect, useLayoutEffect, useRef, useSyncExternalStore } from "react";
import type { HomeMode } from "@/components/homeMenuModel";
import { flyBack, landed as roomIsThere, type Landing, type RoomDraft } from "@/components/rooms/flightPlan";
import { usePrefersReducedMotion } from "@/lib/accessibility";
import { useBrowserBackGuard } from "@/lib/browserBack";
import { goHome, leaveScreen } from "@/lib/goHome";
import { useBackToClose } from "@/lib/useBackGuard";
import { useInFront } from "@/lib/useInFront";

const never = () => () => {};

/**
 * The keys pressed on home's copy of the room. It still answers while this screen is being made, so both they
 * and the draft, for `adopt`, are read once more as this one comes to lie over it.
 */
export function usePressedBefore<M extends HomeMode>(landing: Landing<M> | null, adopt: (draft: Landing<M>["draft"]) => void) {
  const latest = useRef(adopt);
  useLayoutEffect(() => {
    latest.current = adopt;
  });
  useLayoutEffect(() => {
    if (!landing) return;
    roomIsThere();
    latest.current(landing.draft);
  }, [landing]);
  const back = useSyncExternalStore(never, () => landing?.back ?? false, () => false);
  const start = useSyncExternalStore(never, () => (landing?.start && !landing.back) ?? false, () => false);
  return { start, back };
}

/** The way out of a room: the camera flies back where it flew in, and otherwise the screen goes as `leave` says. */
export function useRoomBack(draft: RoomDraft, landed: boolean, leave?: () => void): () => void {
  const reduceMotion = usePrefersReducedMotion();
  const away = leave ?? (landed ? goHome : leaveScreen);
  return () => {
    if (reduceMotion || !landed || !flyBack(draft, away)) away();
  };
}

/** The system's own ways back out of a room: Android's always, and the browser's where the camera has a way to fly. `already`: as for a start. */
export function useRoomLeaving(back: () => void, landed: boolean, already: boolean, active = true): void {
  const reduceMotion = usePrefersReducedMotion();
  const inFront = useInFront();
  useBackToClose(back, active);
  const latest = useRef(back);
  useEffect(() => {
    latest.current = back;
  });
  const leave = useCallback(() => latest.current(), []);
  useBrowserBackGuard(active && landed && inFront && !reduceMotion, leave);
  useEffect(() => {
    if (already) leave();
  }, [already, leave]);
}

/** A start that may be pressed before the room can: it is kept, and done as soon as `ready`. `already`: pressed on home's copy of the room. */
export function useKeptStart(already: boolean, ready: boolean, start: () => void): () => void {
  const kept = useRef(false);
  useEffect(() => {
    if (already) kept.current = true;
  }, [already]);
  useEffect(() => {
    if (!kept.current || !ready) return;
    kept.current = false;
    start();
  });
  return () => {
    if (ready) start();
    else kept.current = true;
  };
}
