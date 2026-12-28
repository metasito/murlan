import { useCallback, useEffect, useState } from "react";
import { useAnimatedReaction, useSharedValue, type SharedValue } from "react-native-reanimated";
import { scheduleOnRN, scheduleOnUI } from "react-native-worklets";
import { webDeps } from "@/lib/platform";
import { armGateWatchdog, gateForced } from "./gateForced";
import { usePlayWordClock, wordStands } from "./playWord";
import { showRuns, type Shown } from "./showClock";
import type { TableTimeline } from "./tableTimeline";
import type { ShownTurn } from "@/components/useTableFeedback";
import type { LandingSignal } from "./useFlightClock";

const NOBODY = () => {};

/**
 * Tells `hear` which move, by its `seq`, the table has shown to its end: landed, the turn passed on, its light sunk and its word
 * gone. The `show` gate (lib/game/turnSchedule.ts). Call it after the effect that lights a pass.
 */
export function useShownGate(hear: ((seq: number) => void) | undefined, { seq, currentTurnIndex, turn, timeline: { air, subscribe }, landing, show }: {
  seq: number;
  currentTurnIndex: number;
  turn: ShownTurn;
  timeline: Pick<TableTimeline, "air" | "subscribe">;
  landing: SharedValue<LandingSignal>;
  show: Pick<Shown, "ms" | "play">;
}): void {
  const { ms, play } = show;
  const elapsed = usePlayWordClock(landing);
  const waits = useSharedValue<number | null>(null);
  const [told, setTold] = useState<number | null>(null);
  const tell = useCallback((of: number) => {
    setTold(of);
    (hear ?? NOBODY)(of);
  }, [hear]);
  const due = hear !== undefined && told !== seq;
  useEffect(() => {
    if (!due) return;
    let asked = false;
    const ask = () => {
      if (asked || air().inFlight || turn.now() !== currentTurnIndex) return;
      asked = true;
      // Asked on the UI thread, behind the light and the word this commit set going.
      scheduleOnUI(() => {
        "worklet";
        if (showRuns({ ms, play }) || wordStands(elapsed)) waits.set(seq);
        else scheduleOnRN(tell, seq);
      });
    };
    ask();
    const leaves = [subscribe(ask), turn.subscribe(ask)];
    return () => leaves.forEach((leave) => leave());
  }, [due, turn, currentTurnIndex, air, subscribe, seq, waits, tell, ms, play, elapsed]);
  useAnimatedReaction(
    () => [ms.value, elapsed.value] as const,
    () => {
      if (waits.value === null || showRuns({ ms, play }) || wordStands(elapsed)) return;
      scheduleOnRN(tell, waits.value);
      waits.set(null);
    },
    webDeps([ms, play, elapsed, waits, tell])
  );
  useEffect(() => {
    if (!due) return;
    return armGateWatchdog(() => {
      gateForced("show");
      tell(seq);
    });
  }, [due, seq, tell]);
}
