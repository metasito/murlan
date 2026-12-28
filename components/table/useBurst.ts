// The effects layer's own life, the same on either platform: what a landing, a roll or its owner throws into the one scene, and the
// frames it is stepped in. A platform's layer only draws it (particleLayer.tsx, particleLayer.web.tsx).
import { useCallback, useImperativeHandle, useState } from "react";
import { useSharedValue, type FrameInfo, type SharedValue } from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { isBombTier } from "@/components/impact";
import { usePrefersReducedMotion, useReduceFlashes } from "@/lib/accessibility";
import { traceOnset, useTraceSource } from "@/lib/e2eTrace";
import { useDuring } from "@/lib/motion";
import { burstIdle, createBurstScene, landInto, lightInto, stepBurst, throwInto, type BurstScene } from "./burstScene";
import { landedOf, rolledOf, useRoll, type EffectsProps } from "./effects";
import type { Rng } from "./particles";
import { useLandingReaction } from "./useLandingReaction";

interface Told {
  /** Draws the scene, on the thread the frames run on. */
  draw: (scene: BurstScene) => void;
  /** `Math.random` where none is given: the UI thread has its own. */
  rng?: Rng;
}

function stepper(scene: SharedValue<BurstScene>, draw: Told["draw"]) {
  return (frame: FrameInfo): boolean => {
    "worklet";
    const v = scene.value;
    stepBurst(v, frame.timeSincePreviousFrame ?? 0);
    draw(v);
    return !burstIdle(v);
  };
}

/** `told` is the first render's. */
export function useBurst({ ref, scale, rim, dust, landing, falling }: Omit<EffectsProps, "room" | "rains">, told: Told): void {
  const [{ draw, rng }] = useState(told);
  const [initial] = useState(createBurstScene);
  const scene = useSharedValue(initial);
  const reduced = usePrefersReducedMotion();
  const gentle = useReduceFlashes();
  // The compiler drops a `useCallback` around a worklet.
  const [onFrame] = useState(() => stepper(scene, draw));
  const wake = useDuring(onFrame);
  useLandingReaction(landing, (l) => {
    "worklet";
    if (reduced || l.catchUp) return;
    const landed = landedOf(l, scale, gentle ? null : rim);
    scene.modify((v) => {
      "worklet";
      landInto(v, landed, dust, scale, rng ?? Math.random);
      // A frame callback registered now first runs a frame after the contact.
      stepBurst(v, 0);
      draw(v);
      return v;
    });
    wake();
    if (isBombTier(l.tier)) scheduleOnRN(traceOnset, "moment", "bombFx");
  });

  useRoll(falling, (f) => {
    "worklet";
    if (reduced || gentle) return;
    const rolled = rolledOf(f, rim);
    scene.modify((v) => {
      "worklet";
      lightInto(v, rolled, f.rollMs);
      return v;
    });
    wake();
  });

  useTraceSource("live", useCallback(() => scene.value.s.live, [scene]));
  useTraceSource("dropped", useCallback(() => scene.value.s.dropped, [scene]));

  useImperativeHandle(ref, () => ({
    emit(spawns) {
      if (reduced) return;
      scene.modify((v) => {
        "worklet";
        throwInto(v, spawns);
        return v;
      });
      wake();
    },
    cue(tier, from) {
      if (reduced || gentle) return;
      const lights = { tier, from, rim, grade: { height: 0 as const, suit: null } };
      scene.modify((v) => {
        "worklet";
        lightInto(v, lights);
        return v;
      });
      wake();
    },
  }), [scene, reduced, gentle, rim, wake]);
}
