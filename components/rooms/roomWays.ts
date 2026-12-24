import { useEffect, useRef } from "react";
import { flyBack, type RoomDraft } from "@/components/rooms/flightPlan";
import { usePrefersReducedMotion } from "@/lib/accessibility";
import { goHome, leaveScreen } from "@/lib/goHome";

/** The way out of a room: the camera flies back where it flew in, and otherwise the screen goes as `leave` says. */
export function useRoomBack(draft: RoomDraft, landed: boolean, leave?: () => void): () => void {
  const reduceMotion = usePrefersReducedMotion();
  const away = leave ?? (landed ? goHome : leaveScreen);
  return () => {
    if (reduceMotion || !landed || !flyBack(draft, away)) away();
  };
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
