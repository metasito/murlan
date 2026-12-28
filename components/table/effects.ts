// What both of the effects layer's platforms are given (particleLayer.tsx, particleLayer.web.tsx).
import type { Ref } from "react";
import { useAnimatedReaction, type SharedValue } from "react-native-reanimated";
import { CARD_H } from "@/components/cardFaceModel";
import { pileScale, type Rect } from "@/components/tableLayout";
import type { Landed, ParticleEmitter } from "./particles";
import type { PileStore } from "./pile";
import type { Lights } from "./rimBand";
import type { Falling } from "./showClock";
import type { LandingPayload, LandingSignal } from "./useFlightClock";

export interface EffectsProps {
  ref?: Ref<ParticleEmitter>;
  room: { width: number; height: number };
  scale: number;
  /** The table's rim in the window. */
  rim: Rect;
  /** The cloth's own colour, light: its dust. */
  dust: string;
  /** The plays in the air, so that what they will throw stands ready as they land. */
  pile?: PileStore;
  landing: SharedValue<LandingSignal>;
  /** The play whose light has set out before its last card is down. */
  falling: SharedValue<Falling | null>;
}

/** `roll` runs once for each play whose light walks with its cards, as the first of them touches. */
export function useRoll(falling: SharedValue<Falling | null>, roll: (f: Falling) => void): void {
  useAnimatedReaction(
    () => (falling.value && falling.value.rollMs > 0 ? falling.value.key : null),
    (key, was) => {
      if (key !== null && key !== was && falling.value) roll(falling.value);
    }
  );
}

export const rolledOf = (f: Falling, rim: Rect): Lights => {
  "worklet";
  return { tier: f.force, grade: { height: f.height, suit: null }, from: f.by, rim };
};

/** `rim`: null for whom running light troubles. */
export function landedOf(l: LandingPayload, scale: number, rim: Rect | null): Landed {
  "worklet";
  return { tier: l.tier, grade: l.grade, cards: l.cards, x: l.x, y: l.y, w: l.span, h: CARD_H(scale * pileScale(l.cards)), from: l.from, crowned: l.crowned, rim };
}
