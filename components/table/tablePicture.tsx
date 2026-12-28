import { useState, type ReactNode } from "react";
import { Image, StyleSheet, View, type ViewStyle } from "react-native";
import Animated, { ReduceMotion, useAnimatedReaction, useAnimatedStyle, useDerivedValue, withTiming, type SharedValue } from "react-native-reanimated";
import type { Point, Rect } from "@/components/tableLayout";
import { clothCopyFor, clothOf, CLOTH_COPIES, RIM_ART, SUIT_GLOW, TABLE_ART, type ClothCopy } from "./clothRect";
import { royalPress } from "@/components/impact";
import { a11yHidden } from "@/lib/a11y";
import { usePrefersReducedMotion } from "@/lib/accessibility";
import type { TableFeltId } from "@/lib/cosmetics";
import { faded, inSteps, useOwnedValue } from "@/lib/motion";
import type { Suit } from "@/lib/game/gameEngine";
import { useOrientedWindow } from "@/lib/device/orientation";
import { usePicture } from "@/lib/pictures";
import { webDeps } from "@/lib/platform";
import { useBrought, useDensity } from "@/lib/sharp";
import { Motion, motionMs, Scrim, TablePlain, withAlpha } from "@/lib/theme";
import { useCloth } from "./cloth";
import { ROYAL_SUIT_ART, TABLE_COPIES } from "./tableArt";
import type { LandingSignal } from "./useFlightClock";
import type { Shown } from "./showClock";
import { useLandingClock } from "./useLandingReaction";
import { boxStyle } from "@/components/boxStyle";
import { evenly } from "@/lib/evenly";

/** The picture's size, and in it the rim, its left and top edges, and the carved suit's middle and size, all in the picture's own units. */
const ART = { ...RIM_ART, ...TABLE_ART, suitY: 136, suitW: 185, suitH: 199, suitGlow: SUIT_GLOW };

/** How wide the rim is of a table whose picture reaches `h` down from it. */
export const rimWideFor = (h: number) => (h / (ART.h - ART.rimY)) * ART.rimW;

/** The picture of the table whose rim is `rim`, and where in the window it lies. */
export function useTablePicture(rim: Rect, shown?: TableFeltId) {
  const chosen = useCloth();
  const id = shown ?? chosen;
  const unit = rim.w / ART.rimW;
  const copies = TABLE_COPIES[id];
  const fit = clothCopyFor(rim, useOrientedWindow(), useDensity());
  const { of, picture } = useBrought<{ of: ClothCopy; picture: () => number }>({ of: fit, picture: copies[fit] }, { of: "whole", picture: copies.whole });
  const piece = CLOTH_COPIES[of];
  return { id, unit, source: picture(), at: { left: rim.x + (piece.x - ART.rimX) * unit, top: rim.y + (piece.y - ART.rimY) * unit, width: piece.w * unit, height: piece.h * unit } };
}

/** The table under the game: its room and cloth in plain colour, and over them the picture once it has loaded. */
export function TablePicture({ rim, cloth: shown, children }: { rim: Rect; /** Shown whatever the player chose. */ cloth?: TableFeltId; children?: ReactNode }) {
  const { id, unit, source: picture, at } = useTablePicture(rim, shown);
  const corner = ART.corner * unit;
  const { room, cloth } = TablePlain[id];
  const { asked, onError } = usePicture(picture);
  return (
    <View style={[StyleSheet.absoluteFill, { backgroundColor: room }]}>
      <View testID="table-cloth" style={[styles.at, { ...boxStyle(rim), borderTopLeftRadius: corner, borderTopRightRadius: corner, backgroundColor: cloth }]} />
      <Image
        key={asked}
        testID="table-picture"
        source={picture}
        onError={onError}
        resizeMode="stretch"
        fadeDuration={0}
        style={[styles.at, at]}
        {...a11yHidden()}
      />
      {children}
    </View>
  );
}

/** The table going dark with its lamps (showClock.ts). */
export function ClothDark({ dark }: { dark: SharedValue<number> }) {
  const style = useAnimatedStyle(() => ({ opacity: dark.value }));
  return <Animated.View testID="cloth-dark" style={[StyleSheet.absoluteFill, styles.dark, style]} />;
}

/** The light the deal comes out of: up on the cloth as the first card leaves, and gone before the last is down. */
const DEAL = { up: 180, stays: 460, out: 620, cloth: 0.55 };
const DEAL_BREATH = 0.55;
const dealLight = (ms: number, clock: number): number => {
  "worklet";
  if (clock < 0) return 0;
  if (ms <= -DEAL.up || ms >= DEAL.stays + DEAL.out) return 0;
  const up = Math.min(1, (ms + DEAL.up) / DEAL.up);
  const left = Math.min(1, (DEAL.stays + DEAL.out - ms) / DEAL.out);
  return up * (2 - up) * left * left;
};
/** The light where the cards will land while letting go of the held cards would play them. */
const READY_LIGHT = 0.6;

/** A play's light on the cloth, from the middle of its cards to nothing at `reach`, a share of the cloth's width: near them, and over the whole of it. */
const NEAR = { reach: 0.27, stops: [[0, 1], [0.38, 0.86], [0.62, 0.42], [0.84, 0.1], [1, 0]] } as const;
const POOL = { reach: 0.62, stops: [[0, 0.8], [0.22, 0.54], [0.5, 0.22], [0.78, 0.05], [1, 0]] } as const;
const poolOf = (lit: string, at: Point, w: number, { reach, stops }: typeof NEAR | typeof POOL): ViewStyle => {
  const r = reach * w;
  return { left: at.x - r, top: at.y - r, width: 2 * r, height: 2 * r, backgroundImage: `radial-gradient(circle ${r}px at ${r}px ${r}px, ${stops.map(([to, a]) => `${withAlpha(lit, a)} ${100 * to}%`).join(", ")})` } as ViewStyle;
};

type Box = { left: number; top: number; width: number; height: number };

/** A royal straight's own suit pressed into the cloth, whatever the table's. */
function RoyalSuit({ suit, box, landing }: { suit: Suit; box: Box; landing: SharedValue<LandingSignal> }) {
  const { elapsed, grade } = useLandingClock(landing, Motion.landing.royal, (l, still) => {
    "worklet";
    return !still && !l.catchUp;
  });
  const pressed = useAnimatedStyle(() => {
    const { opacity, scale } = royalPress(elapsed.value, grade.value.cards);
    return { opacity: grade.value.suit === suit ? opacity : 0, transform: [...evenly(scale)] };
  });
  return <Animated.Image testID="royal-suit" source={ROYAL_SUIT_ART[suit]()} resizeMode="stretch" fadeDuration={0} style={[styles.at, box, pressed]} {...a11yHidden()} />;
}

/** Light on the cloth, in its own colour and from under the middle of the cards: as a play lands (`show`), a breath of it for a deal, and near them alone while a play stands ready. A royal straight presses its own suit in. None of it leaves the cloth. */
export function ClothLight({ rim, pile, landing, show, armed, deal, royal }: { rim: Rect; /** Where the cards land. */ pile: Point; landing: SharedValue<LandingSignal>; show: Pick<Shown, "pile" | "cloth" | "lies">; armed: SharedValue<boolean>; /** The deal's clock, and when on it the first card leaves. */ deal: { clock: SharedValue<number>; startMs: number }; /** The suit of the royal straight on the pile. */ royal: Suit | null }) {
  const reduceMotion = usePrefersReducedMotion();
  const answer = motionMs("tap", reduceMotion);
  const id = useCloth();
  const ready = useOwnedValue(0);
  useAnimatedReaction(
    () => armed.value,
    (now, prev) => {
      if (now !== prev) ready.set(withTiming(now ? READY_LIGHT : 0, { duration: answer, reduceMotion: ReduceMotion.Never }));
    },
    webDeps([armed, ready, answer])
  );
  const { clock: dealt, startMs } = deal;
  const cloth = clothOf(rim);
  /** Out from under the cards where they lie, and as wide as they are. */
  const reach = NEAR.reach * cloth.w;
  const lies = useDerivedValue(() => {
    if (show.pile.value === 0 && show.cloth.value === 0) return { x: 0, y: 0, wide: 1 };
    const { x, y, span } = show.lies.value;
    return { x: x - pile.x, y: y - pile.y, wide: 1 + Math.max(0, span - reach) / (2 * reach) };
  });
  const under = useAnimatedStyle(() => ({ transform: [{ translateX: lies.value.x }, { translateY: lies.value.y }, { scaleX: lies.value.wide }], ...faded(inSteps(Math.max(reduceMotion ? 0 : show.pile.value, DEAL_BREATH * dealLight(dealt.value - startMs, dealt.value), ready.value), 60)) }));
  const round = useAnimatedStyle(() => ({ transform: [{ translateX: lies.value.x }, { translateY: lies.value.y }], ...faded(inSteps(Math.max(reduceMotion ? 0 : show.cloth.value, DEAL.cloth * dealLight(dealt.value - startMs, dealt.value)), 60)) }));
  // The suit outlasts its play, whose answer may land over it.
  const [pressed, setPressed] = useState(royal);
  if (royal !== null && royal !== pressed) setPressed(royal);
  const { lit } = TablePlain[id];
  const middle = { x: pile.x - cloth.x, y: pile.y - cloth.y };
  const unit = rim.w / ART.rimW;
  const box = { left: cloth.w / 2 - (ART.suitW / 2 + ART.suitGlow) * unit, top: rim.y - cloth.y + (ART.suitY - ART.suitH / 2 - ART.suitGlow) * unit, width: (ART.suitW + 2 * ART.suitGlow) * unit, height: (ART.suitH + 2 * ART.suitGlow) * unit };
  return (
    <View
      testID="light-cloth"
      style={[styles.at, styles.clip, { ...boxStyle(cloth), borderTopLeftRadius: cloth.corner, borderTopRightRadius: cloth.corner }]}
    >
      <Animated.View testID="cloth-light" style={[styles.at, poolOf(lit, middle, cloth.w, POOL), round]} />
      <Animated.View testID="pile-light" style={[styles.at, poolOf(lit, middle, cloth.w, NEAR), under]} />
      {pressed && <RoyalSuit suit={pressed} box={box} landing={landing} />}
    </View>
  );
}

const styles = StyleSheet.create({ at: { position: "absolute" }, clip: { overflow: "hidden" }, dark: { backgroundColor: Scrim.solid } });
