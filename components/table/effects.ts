// What both of the effects layer's platforms are given (particleLayer.tsx, particleLayer.web.tsx).
import type { Ref } from "react";
import type { SharedValue } from "react-native-reanimated";
import { CARD_H, FIELD_SCALE } from "@/components/cardFaceModel";
import type { Rect } from "@/components/tableLayout";
import type { Landed, ParticleEmitter } from "./particles";
import type { LandingPayload, LandingSignal } from "./useFlightClock";

export interface EffectsProps {
  ref?: Ref<ParticleEmitter>;
  room: { width: number; height: number };
  /** The cloth inside its rim, which a bomb's rings never leave. */
  cloth: Rect & { corner: number };
  scale: number;
  /** The cloth's own colour, light: its dust. */
  dust: string;
  landing: SharedValue<LandingSignal>;
  /** Where it stands among the table's layers: under the cards, or over the dimmed table for a won match. */
  layer: number;
}

export function landedOf(l: LandingPayload, scale: number): Landed {
  "worklet";
  return { tier: l.tier, cards: l.cards, x: l.x, y: l.y, w: l.span, h: CARD_H(scale * FIELD_SCALE) };
}
