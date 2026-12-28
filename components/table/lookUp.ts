// The way out of a table: the camera looks up from it into its room, as it does when a match ends
// (lib/timeline/matchEnding.ts), and only then is it left for what stands there next.
import { useEffect, useEffectEvent, useLayoutEffect, useState } from "react";
import { cancelAnimation, Easing, ReduceMotion, withTiming, type SharedValue } from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { CAMERA_MS } from "@/components/parts/camera";
import { cameUp, standTable } from "@/components/table/leftTable";
import { usePrefersReducedMotion } from "@/lib/accessibility";
import { event } from "@/lib/device/feedback";
import { e2e } from "@/lib/e2eConfig";
import { useOwnedValue } from "@/lib/motion";
import { MATCH_BACK } from "@/lib/timeline/matchEnding";
import { Motion } from "@/lib/theme";

/** Whether this table is being left. `ending` is `matchRoom`'s clock; `inRoom` says that the camera is up there already, before the match's board. */
export function useLookUp(ending: SharedValue<number>, inRoom: boolean): boolean {
  const still = usePrefersReducedMotion() || e2e.noFlight;
  const [left, setLeft] = useState<{ leave: () => void } | null>(null);
  useEffect(() => (still ? undefined : standTable((leave) => setLeft((now) => now ?? { leave }))), [still]);

  const fades = useOwnedValue(0);
  const standsInRoom = useEffectEvent(() => inRoom);
  useLayoutEffect(() => {
    if (!left) return;
    let owed = true;
    const go = () => {
      if (!owed) return;
      owed = false;
      cameUp();
      left.leave();
    };
    // Cut short too: a match that ends meanwhile takes `ending` over, and the player is on their way out all the same.
    const there = () => {
      "worklet";
      scheduleOnRN(go);
    };
    const up = () => {
      const { from: room, to: table, ms } = MATCH_BACK;
      event([{ kind: "camera", ms }]);
      cancelAnimation(ending);
      ending.set(table);
      ending.set(
        withTiming(room, { duration: ms, easing: Easing.linear, reduceMotion: ReduceMotion.Never }, there)
      );
    };
    // The room is drawn once out of sight before anything moves; the board only has to fade.
    const soon = standsInRoom() ? undefined : setTimeout(up, CAMERA_MS.drawn);
    if (soon === undefined) {
      fades.set(
        withTiming(1, { duration: Motion.duration.tap, reduceMotion: ReduceMotion.Never }, there)
      );
    }
    return () => {
      clearTimeout(soon);
      // A table that goes by itself on the way is still left by the player.
      go();
    };
  }, [ending, fades, left]);
  return left !== null;
}
