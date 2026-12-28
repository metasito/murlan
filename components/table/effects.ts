// What both of the effects layer's platforms are given (particleLayer.tsx, particleLayer.web.tsx).
import type { Ref } from "react";
import type { SharedValue } from "react-native-reanimated";
import { CARD_H } from "@/components/cardFaceModel";
import { pileScale, type Rect } from "@/components/tableLayout";
import type { Landed, ParticleEmitter } from "./particles";
import type { LandingPayload, LandingSignal } from "./useFlightClock";

export interface EffectsProps {
  ref?: Ref<ParticleEmitter>;
  room: { width: number; height: number };
  scale: number;
  /** The table's rim in the window. */
  rim: Rect;
  /** The cloth's own colour, light: its dust. */
  dust: string;
  landing: SharedValue<LandingSignal>;
}

/** `rim`: null for whom running light troubles. */
export function landedOf(l: LandingPayload, scale: number, rim: Rect | null): Landed {
  "worklet";
  return { tier: l.tier, grade: l.grade, cards: l.cards, x: l.x, y: l.y, w: l.span, h: CARD_H(scale * pileScale(l.cards)), from: l.from, rim };
}
