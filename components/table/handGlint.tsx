import { useEffect, useMemo, useRef } from "react";
import { StyleSheet } from "react-native";
import Animated, { Easing, ReduceMotion, useAnimatedReaction, useAnimatedStyle, withTiming, type SharedValue } from "react-native-reanimated";
import { a11yHidden } from "@/lib/a11y";
import { usePrefersReducedMotion, useReduceFlashes } from "@/lib/accessibility";
import type { Card } from "@/lib/game/gameEngine";
import { faded, lightInSteps, useOwnedValue } from "@/lib/motion";
import { webDeps } from "@/lib/platform";
import { useDecoded } from "@/lib/sharp";
import { Motion } from "@/lib/theme";
import { GLINT_ART, GLINT_SEEN } from "./glintArt";
import { glintOn } from "./glintModel";
import type { Lamps } from "./lamps";

/** The viewer's lamp on its way over the hand: how far it is, 1 once it is past, over how many cards, and where it came from. */
export interface HandGlint {
  at: SharedValue<number>;
  cards: SharedValue<number>;
  pass: Lamps["pass"];
}

/** Sends the light over the hand once a turn (`on`), in the frame the viewer's lamp begins to burn: it may still stay at another seat. */
export function useHandGlint(on: boolean, cards: number, { bottom, pass }: Lamps): HandGlint {
  const reduceMotion = usePrefersReducedMotion();
  const still = useReduceFlashes() || reduceMotion;
  const at = useOwnedValue(1);
  const over = useOwnedValue(cards);
  const waits = useOwnedValue(false);
  const was = useRef(on);
  useEffect(() => {
    const comes = on && !was.current;
    was.current = on;
    if (!on || still) {
      waits.set(false);
      at.set(1);
    } else if (comes) {
      over.set(cards);
      waits.set(true);
    }
  }, [on, still, cards, at, over, waits]);
  useAnimatedReaction(
    () => waits.get() && bottom.get() > 0,
    (starts) => {
      if (!starts) return;
      waits.set(false);
      at.set(0);
      at.set(withTiming(1, { duration: Motion.handGlint, easing: Easing.inOut(Easing.sin), reduceMotion: ReduceMotion.Never }));
    },
    webDeps([waits, bottom, at])
  );
  return useMemo(() => ({ at, cards: over, pass }), [at, over, pass]);
}

/** What a card's lacquer mirrors of that light: first along the edges it comes to, then along those it leaves. */
export function CardGlint({ card, order, w, h, glint, over }: { card: Card; order: number; w: number; h: number; glint: HandGlint; /** Its layer: the one over the face. */ over: number }) {
  const { left, right } = GLINT_ART[card.suit ? `${card.rank}_${card.suit}` : card.rank];
  const { at, cards, pass } = glint;
  const comes = useAnimatedStyle(() => {
    const t = at.get();
    return faded(lightInSteps(t >= 1 ? 0 : glintOn(order, cards.get(), t, pass.get()?.from === "right").left));
  });
  const goes = useAnimatedStyle(() => {
    const t = at.get();
    return faded(lightInSteps(t >= 1 ? 0 : glintOn(order, cards.get(), t, pass.get()?.from === "right").right));
  });
  useDecoded(left());
  useDecoded(right());
  const box = [styles.at, { zIndex: over, width: w, height: h * GLINT_SEEN }];
  return (
    <>
      <Animated.Image testID="card-glint" source={left()} resizeMode="stretch" fadeDuration={0} style={[box, comes]} {...a11yHidden()} />
      <Animated.Image source={right()} resizeMode="stretch" fadeDuration={0} style={[box, goes]} {...a11yHidden()} />
    </>
  );
}

const styles = StyleSheet.create({ at: { position: "absolute", left: 0, top: 0, pointerEvents: "none" } });
