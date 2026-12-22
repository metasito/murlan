import { useEffect } from "react";
import { armGateWatchdog, gateForced } from "./gateForced";

/** Tells `hear` of each throw in the air, and of its landing: the `landing` gate (lib/game/turnSchedule.ts). */
export function usePlayOutGate(hear: ((inAir: boolean) => void) | undefined, inFlight: boolean): void {
  useEffect(() => {
    if (!hear) return;
    hear(inFlight);
    if (!inFlight) return;
    return armGateWatchdog(() => {
      gateForced("landing");
      hear(false);
    });
  }, [hear, inFlight]);
}
