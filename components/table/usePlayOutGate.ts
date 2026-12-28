import { useEffect } from "react";
import { armGateWatchdog, gateForced } from "./gateForced";
import type { TableTimeline } from "./tableTimeline";

/** Tells `hear` of each throw in the air, and of its landing: the `landing` gate (lib/game/turnSchedule.ts). */
export function usePlayOutGate(hear: ((inAir: boolean) => void) | undefined, { air, subscribe }: Pick<TableTimeline, "air" | "subscribe">): void {
  useEffect(() => {
    if (!hear) return;
    let heard: boolean | null = null;
    let disarm: (() => void) | undefined;
    const tell = () => {
      const { inFlight } = air();
      if (inFlight === heard) return;
      heard = inFlight;
      disarm?.();
      disarm = inFlight
        ? armGateWatchdog(() => {
            gateForced("landing");
            hear(false);
          })
        : undefined;
      hear(inFlight);
    };
    tell();
    const leave = subscribe(tell);
    return () => {
      leave();
      disarm?.();
    };
  }, [hear, air, subscribe]);
}
