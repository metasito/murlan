import { useCallback, useEffect, useRef } from "react";
import { flyBack, type RoomDraft } from "@/components/rooms/flightPlan";
import { usePrefersReducedMotion } from "@/lib/accessibility";
import { useBrowserBackGuard } from "@/lib/browserBack";
import { goHome, leaveScreen } from "@/lib/goHome";
import { useBackToClose } from "@/lib/useBackGuard";
import { useInFront } from "@/lib/useInFront";

/** The way out of a room: the camera flies back where it flew in, and otherwise the screen goes as `leave` says. */
export function useRoomBack(draft: RoomDraft, landed: boolean, leave?: () => void): () => void {
  const reduceMotion = usePrefersReducedMotion();
  const away = leave ?? (landed ? goHome : leaveScreen);
  return () => {
    if (reduceMotion || !landed || !flyBack(draft, away)) away();
  };
}

/** The system's own ways back out of a room: Android's always, and the browser's where the camera has a way to fly. */
export function useRoomLeaving(back: () => void, landed: boolean, active = true): void {
  const reduceMotion = usePrefersReducedMotion();
  const inFront = useInFront();
  useBackToClose(back, active);
  const latest = useRef(back);
  useEffect(() => {
    latest.current = back;
  });
  const leave = useCallback(() => latest.current(), []);
  useBrowserBackGuard(active && landed && inFront && !reduceMotion, leave);
}

/** A start that may be pressed before the room can: it is kept, and done as soon as `ready`. `already`: pressed on home's copy of the room. */
export function useKeptStart(already: boolean, ready: boolean, start: () => void): () => void {
  const kept = useRef(already);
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
