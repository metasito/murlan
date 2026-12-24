import React from "react";
import Animated, { FadeIn, type CSSAnimationKeyframes } from "react-native-reanimated";
import { CardView } from "@/components/CardView";
import { usePrefersReducedMotion } from "@/lib/accessibility";
import type { Card } from "@/lib/game/gameEngine";
import { SINE_EASE, useAmbient } from "@/lib/motion";
import { Motion } from "@/lib/theme";

const STAND_IN: Card = { id: "wait", rank: "3", suit: "spades", isJoker: false };
const SCALE = 0.7;

const at = (deg: number, ease = false) => ({ transform: [{ perspective: 400 }, { rotateY: `${deg}deg` }], ...(ease && { animationTimingFunction: SINE_EASE }) });
/** Edge on it changes to the side that comes round, which is the same back: it is never seen from behind. */
const TURNS = { keyframes: { "0%": at(0, true), "38%": at(90), "38.1%": at(-90, true), "76%": at(0), "100%": at(0) } as CSSAnimationKeyframes, duration: Motion.duration.dwell };

/** What is waited for longer than a moment: a card face down that turns over, rests, and turns again. */
export function TurningCard({ after = 0 }: { after?: number }) {
  const reduceMotion = usePrefersReducedMotion();
  const turning = useAmbient(TURNS);
  return (
    <Animated.View entering={reduceMotion ? undefined : FadeIn.duration(Motion.duration.shift).delay(after)}>
      <Animated.View style={turning}>
        <CardView card={STAND_IN} faceDown scale={SCALE} decorative />
      </Animated.View>
    </Animated.View>
  );
}
