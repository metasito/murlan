import { useCallback, useEffect, useMemo, useRef } from "react";
import { Image, Platform, StyleSheet, View, type ViewStyle } from "react-native";
import Animated, { Easing, ReduceMotion, useAnimatedReaction, useAnimatedStyle, withTiming, type SharedValue } from "react-native-reanimated";
import { Asset } from "expo-asset";
import { boxStyle } from "@/components/boxStyle";
import { BAKED } from "@/components/cardFaceModel";
import type { Rect } from "@/components/tableLayout";
import { a11yHidden } from "@/lib/a11y";
import { usePrefersReducedMotion, useReduceFlashes } from "@/lib/accessibility";
import type { Card } from "@/lib/game/gameEngine";
import { faded, lightInSteps, useOwnedValue } from "@/lib/motion";
import { webDeps } from "@/lib/platform";
import { useDecoded } from "@/lib/sharp";
import { Motion } from "@/lib/theme";
import { glintMs, glintOn } from "./glintModel";
import { cornerCell, edgeCell, GLINT_AT, GLINT_SHEET, type GlintSide } from "./glintSheet";
import type { Lamps } from "./lamps";

/** The viewer's lamp on its way over the hand: how far it is, under 0 while it is still to come and 1 once it is past, over how many cards, and where it came from. */
export interface HandGlint {
  at: SharedValue<number>;
  cards: SharedValue<number>;
  pass: Lamps["pass"];
  /** Puts it out at once: the viewer reaches for a card. */
  out: () => void;
}

/** Sends the light over the hand once a turn (`on`), a beat after the viewer's lamp begins to burn: it may still stay at another seat. */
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
      const run = glintMs(over.get());
      at.set(-Motion.handGlint.after / run);
      at.set(withTiming(1, { duration: Motion.handGlint.after + run, easing: Easing.linear, reduceMotion: ReduceMotion.Never }));
    },
    webDeps([waits, bottom, at, over])
  );
  const out = useCallback(() => {
    waits.set(false);
    at.set(1);
  }, [waits, at]);
  return useMemo(() => ({ at, cards: over, pass, out }), [at, over, pass, out]);
}

const WEB = Platform.OS === "web";
const SHEETS = {
  corner: () => require("../../assets/images/cards/glint_corners.webp") as number,
  edge: () => require("../../assets/images/cards/glint_edge.webp") as number,
};

/** `cell` of one of the sheets drawn where that lies on a card, `k` points to its pixel. */
function Piece({ of, cell, k }: { of: keyof typeof SHEETS; cell: Rect; k: number }) {
  const at = GLINT_AT[of];
  const sheet = SHEETS[of]();
  const box = boxStyle({ x: at.x * k, y: at.y * k, w: at.w * k, h: at.h * k });
  const [w, h] = [GLINT_SHEET[of].w * k, GLINT_SHEET[of].h * k];
  if (WEB) {
    const cut = { backgroundImage: `url("${Asset.fromModule(sheet).uri}")`, backgroundPosition: `${-cell.x * k}px ${-cell.y * k}px`, backgroundSize: `${w}px ${h}px`, backgroundRepeat: "no-repeat" } as ViewStyle;
    return <View style={[styles.at, box, cut]} />;
  }
  return (
    <View style={[styles.at, styles.clip, box]}>
      <Image source={sheet} resizeMode="stretch" fadeDuration={0} style={[styles.at, { left: -cell.x * k, top: -cell.y * k, width: w, height: h }]} />
    </View>
  );
}

function Mirrored({ card, side, k }: { card: string; side: GlintSide; k: number }) {
  const corner = cornerCell(card, side);
  return (
    <>
      <Piece of="edge" cell={edgeCell(side)} k={k} />
      {corner && <Piece of="corner" cell={corner} k={k} />}
    </>
  );
}

/** What a card's corner and upper edge mirror of that light: first along the edges it comes to, then along those it leaves. */
export function CardGlint({ card, order, w, glint, over }: { card: Card; order: number; w: number; glint: HandGlint; /** Its layer: the one over the face. */ over: number }) {
  const of = card.suit ? `${card.rank}_${card.suit}` : card.rank;
  const { at, cards, pass } = glint;
  const comes = useAnimatedStyle(() => {
    const t = at.get();
    return faded(lightInSteps(t >= 1 ? 0 : glintOn(order, cards.get(), t, pass.get()?.from === "right").left));
  });
  const goes = useAnimatedStyle(() => {
    const t = at.get();
    return faded(lightInSteps(t >= 1 ? 0 : glintOn(order, cards.get(), t, pass.get()?.from === "right").right));
  });
  useDecoded(SHEETS.corner());
  useDecoded(SHEETS.edge());
  const k = w / BAKED.glint;
  return (
    <>
      <Animated.View testID="card-glint" style={[styles.whole, { zIndex: over }, comes]} {...a11yHidden()}>
        <Mirrored card={of} side="left" k={k} />
      </Animated.View>
      <Animated.View style={[styles.whole, { zIndex: over }, goes]} {...a11yHidden()}>
        <Mirrored card={of} side="right" k={k} />
      </Animated.View>
    </>
  );
}

const styles = StyleSheet.create({ at: { position: "absolute" }, whole: { position: "absolute", left: 0, top: 0, width: "100%", height: "100%", pointerEvents: "none" }, clip: { overflow: "hidden" } });
