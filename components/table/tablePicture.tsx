import { memo, useEffect, useRef, useState, type ReactNode } from "react";
import { Image, StyleSheet, View } from "react-native";
import Animated, { Easing, ReduceMotion, useAnimatedReaction, useAnimatedStyle, useDerivedValue, withSequence, withTiming, type SharedValue } from "react-native-reanimated";
import type { Rect, TableLayout } from "@/components/tableLayout";
import type { FlyDirection } from "@/components/seatLayout";
import { clothCopyFor, clothOf, CLOTH_COPIES, RIM_ART, SUIT_GLOW, TABLE_ART, type ClothCopy } from "./clothRect";
import { grooveLight, landingLight, royalPress, waveLight, type ImpactTier } from "@/components/impact";
import { a11yHidden } from "@/lib/a11y";
import { usePrefersReducedMotion } from "@/lib/accessibility";
import type { TableFeltId } from "@/lib/cosmetics";
import { useOwnedValue } from "@/lib/motion";
import type { Suit } from "@/lib/game/gameEngine";
import { useOrientedWindow } from "@/lib/device/orientation";
import { usePicture } from "@/lib/pictures";
import { webDeps } from "@/lib/platform";
import { useBrought, useDensity } from "@/lib/sharp";
import { Motion, motionMs, Scrim, TablePlain } from "@/lib/theme";
import { useCloth } from "./cloth";
import { GROOVE_ART, ROYAL_SUIT_ART, SUIT_LIGHT_ART, TABLE_COPIES } from "./tableArt";
import { turnGlow } from "./turnGlow";
import type { LandingSignal } from "./useFlightClock";
import type { PlayGrade } from "@/lib/playGrade";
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

/** As long as the longest of what a landing lights. */
const SUIT_LIGHT_FOR = Motion.landing.royal;

const GLIDE = Easing.inOut(Easing.quad);

const SPREAD = 0.35;

/** The light that says whose turn it is: one glides to the seat `on` the move, and gives way to a warmer one under the viewer's hand. It spreads once at a seat that comes down to its last card, and only then moves on. */
export const TurnLight = memo(function TurnLight({ places, on, lasts = "" }: { places: TableLayout["turnLight"]; on: FlyDirection | null; /** The seats that hold one card, a space between them. */ lasts?: string }) {
  const reduceMotion = usePrefersReducedMotion();
  const cloth = useCloth();
  const [lastOn, setLastOn] = useState(on ?? "bottom");
  if (on !== null && on !== lastOn) setLastOn(on);
  const home = places.top;
  const to = { x: places[lastOn].x + places[lastOn].w / 2 - home.x - home.w / 2, y: places[lastOn].y + places[lastOn].h / 2 - home.y - home.h / 2 };
  const x = useOwnedValue(to.x);
  const y = useOwnedValue(to.y);
  const seat = useOwnedValue(on !== null && on !== "bottom" ? 1 : 0);
  const hand = useOwnedValue(on === "bottom" ? 1 : 0);
  const spread = useOwnedValue(0);
  const had = useRef(lasts);
  /** While it spreads, where it goes next waits. */
  const spreading = useOwnedValue(false);
  const next = useOwnedValue({ x: to.x, y: to.y, seat: on !== null && on !== "bottom" ? 1 : 0, ms: 0 });
  useEffect(() => {
    const called = lasts.includes(lastOn) && !had.current.includes(lastOn);
    had.current = lasts;
    if (!called || reduceMotion) return;
    spreading.set(true);
    const over = () => {
      "worklet";
      spreading.set(false);
    };
    const half = { duration: Motion.lastCard / 2, easing: GLIDE, reduceMotion: ReduceMotion.Never };
    spread.set(withSequence(withTiming(1, half), withTiming(0, half, over)));
  }, [lasts, lastOn, reduceMotion, spread, spreading]);
  useEffect(() => {
    const ms = motionMs("turnLight", reduceMotion);
    next.set({ x: to.x, y: to.y, seat: on !== null && on !== "bottom" ? 1 : 0, ms });
    hand.set(withTiming(on === "bottom" ? 1 : 0, { duration: ms, easing: GLIDE, reduceMotion: ReduceMotion.Never }));
  }, [on, to.x, to.y, reduceMotion, next, hand]);
  useAnimatedReaction(
    () => (spreading.get() ? null : next.get()),
    (goes) => {
      if (goes === null) return;
      const timing = { duration: goes.ms, easing: GLIDE, reduceMotion: ReduceMotion.Never };
      x.set(withTiming(goes.x, timing));
      y.set(withTiming(goes.y, timing));
      seat.set(withTiming(goes.seat, timing));
    }
  );
  const seatStyle = useAnimatedStyle(() => ({ opacity: seat.value, transform: [{ translateX: x.value }, { translateY: y.value }, ...evenly(1 + SPREAD * spread.value)] }));
  const handStyle = useAnimatedStyle(() => ({ opacity: hand.value }));
  return (
    <>
      <Animated.View testID="turn-light" style={[styles.at, boxStyle(home), turnGlow(cloth, "seat"), seatStyle]} />
      <Animated.View testID="hand-light" style={[styles.at, boxStyle(places.bottom), turnGlow(cloth, "hand"), handStyle]} />
    </>
  );
});

/** The cloth going dark under a bomb on its way down. */
export function ClothDark({ dark }: { dark: SharedValue<number> }) {
  const style = useAnimatedStyle(() => ({ opacity: dark.value }));
  return <Animated.View testID="cloth-dark" style={[StyleSheet.absoluteFill, styles.dark, style]} />;
}

/** As bright as a deal's onset lights the suit. */
const DEAL_BREATH: ImpactTier = "straight";
/** The carved suit's light while letting go of the held cards would play them. */
const READY_LIGHT = 0.6;

interface Landed { elapsed: SharedValue<number>; tier: SharedValue<ImpactTier>; grade: SharedValue<PlayGrade> }

/** A suit's outline with light in it, burning in its groove and, off a play that is worth it, running out over the cloth. `of`: the suit of the plays it answers, null for all that are not of one suit. */
function Groove({ picture, box, of, landed: { elapsed, tier, grade }, testID }: { picture: number; box: { left: number; top: number; width: number; height: number }; of: Suit | null; landed: Landed; testID: string }) {
  const w = box.width;
  const lit = useDerivedValue(() => {
    const { suit, run, cards } = grade.value;
    if (suit !== of) return { opacity: 0, scale: 1, lit: 1 };
    const light = grooveLight(elapsed.value, tier.value, run);
    return suit === null ? light : { ...royalPress(elapsed.value, cards), lit: 1 };
  });
  // The groove burns from the left: its box comes in from there, and the picture in it stands still.
  const window = useAnimatedStyle(() => ({ opacity: lit.value.opacity, transform: [...evenly(lit.value.scale), { translateX: (lit.value.lit - 1) * w }] }));
  const still = useAnimatedStyle(() => ({ transform: [{ translateX: (1 - lit.value.lit) * w }] }));
  const wave = useAnimatedStyle(() => {
    const { suit, run } = grade.value;
    const { opacity, scale } = waveLight(elapsed.value, tier.value, run);
    return { opacity: suit === of ? opacity : 0, transform: [...evenly(scale)] };
  });
  const size = { width: box.width, height: box.height };
  return (
    <>
      <Animated.View testID={testID} style={[styles.at, styles.clip, box, window]} {...a11yHidden()}>
        <Animated.Image source={picture} resizeMode="stretch" fadeDuration={0} style={[size, still]} />
      </Animated.View>
      <Animated.Image testID={`${testID}-wave`} source={picture} resizeMode="stretch" fadeDuration={0} style={[styles.at, box, wave]} {...a11yHidden()} />
    </>
  );
}

/** A royal straight's own suit pressed into the cloth, whatever the table's. */
function RoyalSuit({ suit, box, landed }: { suit: Suit; box: { left: number; top: number; width: number; height: number }; landed: Landed }) {
  const { inlay, outline } = ROYAL_SUIT_ART[suit];
  const { elapsed, grade } = landed;
  const pressed = useAnimatedStyle(() => {
    const { opacity, scale } = royalPress(elapsed.value, grade.value.cards);
    return { opacity: grade.value.suit === suit ? opacity : 0, transform: [...evenly(scale)] };
  });
  return (
    <>
      <Animated.Image testID="royal-suit" source={inlay()} resizeMode="stretch" fadeDuration={0} style={[styles.at, box, pressed]} {...a11yHidden()} />
      <Groove testID="royal-groove" picture={outline()} box={box} of={suit} landed={landed} />
    </>
  );
}

/** Light on the cloth as a play lands or stands ready to: out of the carved suit, a breath for most and for a deal, and for a grand play the whole suit pressed large. A landing lights the suit's groove round it too, and a royal straight presses its own suit in instead. None of it leaves the cloth. */
export function ClothLight({ rim, landing, armed, deal, royal }: { rim: Rect; landing: SharedValue<LandingSignal>; armed: SharedValue<boolean>; /** The deal's clock, and when on it the first card leaves. */ deal: { clock: SharedValue<number>; startMs: number }; /** The suit of the royal straight on the pile. */ royal: Suit | null }) {
  const reduceMotion = usePrefersReducedMotion();
  const answer = motionMs("tap", reduceMotion);
  const suitLight = SUIT_LIGHT_ART[useCloth()]();
  const ready = useOwnedValue(0);
  useAnimatedReaction(
    () => armed.value,
    (now, prev) => {
      if (now !== prev) ready.set(withTiming(now ? READY_LIGHT : 0, { duration: answer, reduceMotion: ReduceMotion.Never }));
    },
    webDeps([armed, ready, answer])
  );
  const landed = useLandingClock(landing, SUIT_LIGHT_FOR, (l, still) => {
    "worklet";
    return !still && !l.catchUp;
  });
  const { elapsed, tier, grade } = landed;
  const { clock: dealt, startMs } = deal;
  const style = useAnimatedStyle(() => {
    const { suit, run } = grade.value;
    const { opacity, scale } = landingLight(elapsed.value, tier.value, run);
    const breath = dealt.value > startMs ? landingLight(dealt.value - startMs, DEAL_BREATH).opacity : 0;
    return { opacity: Math.max(suit === null ? opacity : 0, breath, ready.value), transform: [...evenly(suit === null ? scale : 1)] };
  });
  // The suit outlasts its play, whose answer may land over it.
  const [pressed, setPressed] = useState(royal);
  if (royal !== null && royal !== pressed) setPressed(royal);
  const unit = rim.w / ART.rimW;
  const cloth = clothOf(rim);
  const box = { left: cloth.w / 2 - (ART.suitW / 2 + ART.suitGlow) * unit, top: rim.y - cloth.y + (ART.suitY - ART.suitH / 2 - ART.suitGlow) * unit, width: (ART.suitW + 2 * ART.suitGlow) * unit, height: (ART.suitH + 2 * ART.suitGlow) * unit };
  return (
    <View
      testID="suit-light-cloth"
      style={[styles.at, styles.clip, { ...boxStyle(cloth), borderTopLeftRadius: cloth.corner, borderTopRightRadius: cloth.corner }]}
    >
      <Animated.Image testID="suit-light" source={suitLight} resizeMode="stretch" fadeDuration={0} style={[styles.at, box, style]} {...a11yHidden()} />
      <Groove testID="suit-groove" picture={GROOVE_ART()} box={box} of={null} landed={landed} />
      {pressed && <RoyalSuit suit={pressed} box={box} landed={landed} />}
    </View>
  );
}


const styles = StyleSheet.create({ at: { position: "absolute" }, clip: { overflow: "hidden" }, dark: { backgroundColor: Scrim.solid } });
