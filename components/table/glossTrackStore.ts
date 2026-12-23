// What the table's ambient tracks share with the lamp's rig, held outside React: which end the felt shows, and whether they stand.
//
// JSX-free, runtime imports relative — docs/agents/checks.md, "Node's TypeScript loader".

import type { SharedValue } from "react-native-reanimated";
import type { LampNow } from "./lampRig.ts";

export interface GlossTracks {
  /** The felt's `EndsProps.side`: while it shows an end of a rested lamp, the rig may stop stepping it (`endsCarry`). A fallback felt that stays, which draws no sway, holds it off 0 too. */
  ends: SharedValue<number>;
  /** The rig's lamp as it is now (`LampRig.now`), which the tracks are baked and steered from. */
  rig: LampNow;
  /** True while every ambient track stands where it is: the page is hidden, or the resting table has paused (`untilRestPause`). */
  halted(): boolean;
  /** Written by the rig alone, which stops its held clock with it. */
  halt(on: boolean): void;
  onHalt(listener: () => void): () => void;
}

export function createGlossTracks(rig: LampNow, ends: SharedValue<number>): GlossTracks {
  let halted = false;
  const listeners = new Set<() => void>();
  return {
    ends,
    rig,
    halted: () => halted,
    halt: (on) => {
      if (on === halted) return;
      halted = on;
      for (const listener of listeners) listener();
    },
    onHalt: (listener) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
}
