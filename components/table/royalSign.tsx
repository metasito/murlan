import { useEffect, useState } from "react";
import { Image, StyleSheet } from "react-native";
import Animated, { Easing, ReduceMotion, useAnimatedStyle, withTiming, type SharedValue } from "react-native-reanimated";
import { boxStyle } from "@/components/boxStyle";
import { signLeft, SIGN_BACK_MS, signTurns } from "@/components/impact";
import type { FlyDirection } from "@/components/seatLayout";
import type { Rect } from "@/components/tableLayout";
import { a11yHidden } from "@/lib/a11y";
import { useReduceFlashes, usePrefersReducedMotion } from "@/lib/accessibility";
import type { Suit } from "@/lib/game/gameEngine";
import { faded, inSteps, lightInSteps, useOwnedValue } from "@/lib/motion";
import { useDecoded } from "@/lib/sharp";
import { Motion, Scrim } from "@/lib/theme";
import { TABLE_ART } from "./clothRect";
import { LAMP_SIDES, restOf, shadeOf } from "./lampLight";
import { levelsOf, type Lamps } from "./lamps";
import type { Shown } from "./showClock";
import { SIGN_ART, SIGN_BOX, SIGN_CLOTH_ART } from "./tableArt";
import { useTablePicture } from "./tablePicture";
import type { LandingSignal } from "./useFlightClock";
import { useLandingReaction } from "./useLandingReaction";

const { sign: SIGN } = Motion.landing;

function Shade({ side, suit, lamps }: { side: FlyDirection; suit: Suit; lamps: Lamps }) {
  const falls = useAnimatedStyle(() => faded(lightInSteps(shadeOf(side, levelsOf(lamps)))));
  const art = SIGN_ART[suit][side === "bottom" ? "hand" : side === "right" ? "left" : side];
  return <Animated.Image source={art()} resizeMode="stretch" fadeDuration={0} style={[styles.whole, side === "right" && styles.over, falls]} />;
}

/** The same piece of the same table, in the same light, with the suit carved into it that the straight is of. */
function Sign({ suit, rim, lamps, landing, show, stands }: { suit: Suit; /** While its straight is the one on top. */ stands: boolean; rim: Rect; lamps: Lamps; landing: SharedValue<LandingSignal>; show: Pick<Shown, "ms" | "play"> }) {
  const reduceMotion = usePrefersReducedMotion();
  const calm = useReduceFlashes() || reduceMotion;
  const { id, unit, source, at } = useTablePicture(rim);
  const box = { x: rim.x + (SIGN_BOX.x - TABLE_ART.rimX) * unit, y: rim.y + (SIGN_BOX.y - TABLE_ART.rimY) * unit, w: SIGN_BOX.w * unit, h: SIGN_BOX.h * unit };
  const { ground } = SIGN_ART[suit];
  const cloth = SIGN_CLOTH_ART[id];
  const turned = useOwnedValue(0);
  const away = useOwnedValue(0);
  useLandingReaction(landing, (l) => {
    "worklet";
    if (l.catchUp || l.tier !== "royal_straight") return;
    away.set(0);
    turned.set(calm ? withTiming(1, { duration: SIGN.calm, reduceMotion: ReduceMotion.Never }) : 1);
  });
  useEffect(() => {
    away.set(stands ? 0 : withTiming(SIGN_BACK_MS, { duration: SIGN_BACK_MS, easing: Easing.linear, reduceMotion: ReduceMotion.Never }));
  }, [stands, away]);
  const { ms, play } = show;
  const shown = useAnimatedStyle(() => {
    const falls = ms.get();
    return faded(inSteps(Math.max(turned.get() * signLeft(away.get()), falls < 0 && play.get().tier === "royal_straight" ? signTurns(falls) : 0), 60));
  });
  const rests = useAnimatedStyle(() => faded(restOf(levelsOf(lamps))));
  useDecoded(ground());
  useDecoded(cloth());
  return (
    <Animated.View testID="royal-sign" needsOffscreenAlphaCompositing style={[styles.at, styles.clip, boxStyle(box), shown]} {...a11yHidden()}>
      <Image source={source} resizeMode="stretch" fadeDuration={0} style={[styles.at, { ...at, left: at.left - box.x, top: at.top - box.y }]} />
      <Image source={cloth()} resizeMode="stretch" fadeDuration={0} style={styles.whole} />
      <Image source={ground()} resizeMode="stretch" fadeDuration={0} style={styles.whole} />
      <Animated.View style={[styles.whole, styles.dark, rests]} />
      {LAMP_SIDES.map((side) => <Shade key={side} side={side} suit={suit} lamps={lamps} />)}
    </Animated.View>
  );
}

/** The table's carved sign turned into a royal straight's own suit from its landing until a little after it has left the pile, when it turns back on the bare cloth. */
export function RoyalSign({ royal, ...of }: { /** The suit of the royal straight on the pile. */ royal: Suit | null; rim: Rect; lamps: Lamps; landing: SharedValue<LandingSignal>; show: Pick<Shown, "ms" | "play"> }) {
  const [suit, setSuit] = useState(royal);
  if (royal !== null && royal !== suit) setSuit(royal);
  return suit && <Sign key={suit} suit={suit} stands={royal === suit} {...of} />;
}

const styles = StyleSheet.create({ at: { position: "absolute" }, whole: { position: "absolute", left: 0, top: 0, width: "100%", height: "100%" }, clip: { overflow: "hidden" }, over: { transform: [{ scaleX: -1 }] }, dark: { backgroundColor: Scrim.solid } });
