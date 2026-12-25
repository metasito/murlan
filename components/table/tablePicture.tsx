import { useEffect, useRef, useState, type ReactNode } from "react";
import { Image, StyleSheet, View } from "react-native";
import Animated, { Easing, ReduceMotion, useAnimatedReaction, useAnimatedStyle, withDelay, withSequence, withTiming, type SharedValue } from "react-native-reanimated";
import type { Rect, TableLayout } from "@/components/tableLayout";
import type { FlyDirection } from "@/components/seatLayout";
import { clothOf, RIM_ART, SUIT_GLOW } from "./clothRect";
import { grooveLight, landingLight, type ImpactTier } from "@/components/impact";
import { a11yHidden } from "@/lib/a11y";
import { usePrefersReducedMotion } from "@/lib/accessibility";
import type { TableFeltId } from "@/lib/cosmetics";
import { useOwnedValue } from "@/lib/motion";
import { usePicture } from "@/lib/pictures";
import { webDeps } from "@/lib/platform";
import { Motion, motionMs, Scrim, TablePlain } from "@/lib/theme";
import { useCloth } from "./cloth";
import { CLOTH_ART, GROOVE_ART } from "./tableArt";
import type { LandingSignal } from "./useFlightClock";
import { useLandingClock } from "./useLandingReaction";
import { boxStyle } from "@/components/boxStyle";

/** The picture's size, and in it the rim, its left and top edges, and the carved suit's middle and size, all in the picture's own units. */
const ART = { ...RIM_ART, w: 1000, h: 880, rimX: 212, rimY: 128, suitY: 136, suitW: 185, suitH: 199, suitGlow: SUIT_GLOW };

/** How wide the rim is of a table whose picture reaches `h` down from it. */
export const rimWideFor = (h: number) => (h / (ART.h - ART.rimY)) * ART.rimW;

/** The table under the game: its room and cloth in plain colour, and over them the picture once it has loaded. */
export function TablePicture({ rim, rise, cloth: shown, children }: { rim: Rect; /** While it comes up from under a room. */ rise?: object; /** Shown whatever the player chose. */ cloth?: TableFeltId; children?: ReactNode }) {
  const chosen = useCloth();
  const id = shown ?? chosen;
  const unit = rim.w / ART.rimW;
  const corner = ART.corner * unit;
  const { room, cloth } = TablePlain[id];
  const picture = CLOTH_ART[id].table();
  const { asked, onError } = usePicture(picture);
  return (
    <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: room }, rise]}>
      <View testID="table-cloth" style={[styles.at, { ...boxStyle(rim), borderTopLeftRadius: corner, borderTopRightRadius: corner, backgroundColor: cloth }]} />
      <Image
        key={asked}
        testID="table-picture"
        source={picture}
        onError={onError}
        resizeMode="stretch"
        style={[styles.at, { left: rim.x - ART.rimX * unit, top: rim.y - ART.rimY * unit, width: ART.w * unit, height: ART.h * unit }]}
        {...a11yHidden()}
      />
      {children}
    </Animated.View>
  );
}

const SUIT_LIGHT_FOR = Motion.landing.bombLight;

const GLIDE = Easing.inOut(Easing.quad);

const SPREAD = 0.35;

/** The light that says whose turn it is: one glides to the seat `on` the move, and gives way to a warmer one under the viewer's hand. It spreads once at a seat that comes down to its last card, and only then moves on. */
export function TurnLight({ places, on, lasts = "" }: { places: TableLayout["turnLight"]; on: FlyDirection | null; /** The seats that hold one card, a space between them. */ lasts?: string }) {
  const reduceMotion = usePrefersReducedMotion();
  const art = CLOTH_ART[useCloth()];
  const light = { seat: art.seat(), hand: art.hand() };
  const seatLight = usePicture(light.seat);
  const handLight = usePicture(light.hand);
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
  const stays = useRef(0);
  useEffect(() => {
    const called = lasts.includes(lastOn) && !had.current.includes(lastOn);
    had.current = lasts;
    if (!called || reduceMotion) return;
    stays.current = performance.now() + Motion.lastCard;
    const half = { duration: Motion.lastCard / 2, easing: GLIDE, reduceMotion: ReduceMotion.Never };
    spread.set(withSequence(withTiming(1, half), withTiming(0, half)));
  }, [lasts, lastOn, reduceMotion, spread]);
  useEffect(() => {
    const timing = { duration: motionMs("turnLight", reduceMotion), easing: GLIDE, reduceMotion: ReduceMotion.Never };
    const glide = (share: number) => withDelay(Math.max(0, stays.current - performance.now()), withTiming(share, timing), ReduceMotion.Never);
    x.set(glide(to.x));
    y.set(glide(to.y));
    seat.set(glide(on !== null && on !== "bottom" ? 1 : 0));
    hand.set(withTiming(on === "bottom" ? 1 : 0, timing));
  }, [on, to.x, to.y, reduceMotion, x, y, seat, hand]);
  const seatStyle = useAnimatedStyle(() => ({ opacity: seat.value, transform: [{ translateX: x.value }, { translateY: y.value }, { scale: 1 + SPREAD * spread.value }] }));
  const handStyle = useAnimatedStyle(() => ({ opacity: hand.value }));
  return (
    <>
      <Animated.Image key={`seat${seatLight.asked}`} onError={seatLight.onError} testID="turn-light" source={light.seat} resizeMode="stretch" style={[styles.at, boxStyle(home), seatStyle]} {...a11yHidden()} />
      <Animated.Image key={`hand${handLight.asked}`} onError={handLight.onError} testID="hand-light" source={light.hand} resizeMode="stretch" style={[styles.at, boxStyle(places.bottom), handStyle]} {...a11yHidden()} />
    </>
  );
}

/** The cloth going dark under a bomb on its way down. */
export function ClothDark({ dark }: { dark: SharedValue<number> }) {
  const style = useAnimatedStyle(() => ({ opacity: dark.value }));
  return <Animated.View testID="cloth-dark" style={[StyleSheet.absoluteFill, styles.dark, style]} />;
}

/** As bright as a deal's onset lights the suit. */
const DEAL_BREATH: ImpactTier = "straight";
/** The carved suit's light while letting go of the held cards would play them. */
const READY_LIGHT = 0.6;

/** Light on the cloth as a play lands or stands ready to: out of the carved suit, a breath for most and for a deal, and for a grand play the whole suit pressed large. A landing lights the suit's groove round it too. None of it leaves the cloth. */
export function ClothLight({ rim, landing, armed, deal }: { rim: Rect; landing: SharedValue<LandingSignal>; armed: SharedValue<boolean>; /** The deal's clock, and when on it the first card leaves. */ deal: { clock: SharedValue<number>; startMs: number } }) {
  const reduceMotion = usePrefersReducedMotion();
  const answer = motionMs("tap", reduceMotion);
  const light = CLOTH_ART[useCloth()];
  const ready = useOwnedValue(0);
  useAnimatedReaction(
    () => armed.value,
    (now, prev) => {
      if (now !== prev) ready.set(withTiming(now ? READY_LIGHT : 0, { duration: answer, reduceMotion: ReduceMotion.Never }));
    },
    webDeps([armed, ready, answer])
  );
  const { elapsed, tier } = useLandingClock(landing, SUIT_LIGHT_FOR, (l, still) => {
    "worklet";
    return !still && !l.catchUp;
  });
  const { clock: dealt, startMs } = deal;
  const style = useAnimatedStyle(() => {
    const { opacity, scale } = landingLight(elapsed.value, tier.value);
    const breath = dealt.value > startMs ? landingLight(dealt.value - startMs, DEAL_BREATH).opacity : 0;
    return { opacity: Math.max(opacity, breath, ready.value), transform: [{ scale }] };
  });
  const groove = useAnimatedStyle(() => {
    const { opacity, scale } = grooveLight(elapsed.value, tier.value);
    return { opacity, transform: [{ scale }] };
  });
  const unit = rim.w / ART.rimW;
  const cloth = clothOf(rim);
  const suit = { left: cloth.w / 2 - (ART.suitW / 2 + ART.suitGlow) * unit, top: rim.y - cloth.y + (ART.suitY - ART.suitH / 2 - ART.suitGlow) * unit, width: (ART.suitW + 2 * ART.suitGlow) * unit, height: (ART.suitH + 2 * ART.suitGlow) * unit };
  return (
    <View
      testID="suit-light-cloth"
      style={[styles.at, styles.clip, { ...boxStyle(cloth), borderTopLeftRadius: cloth.corner, borderTopRightRadius: cloth.corner }]}
    >
      <Animated.Image
        testID="suit-light"
        source={light.suit()}
        resizeMode="stretch"
        style={[styles.at, suit, style]}
        {...a11yHidden()}
      />
      <Animated.Image testID="suit-groove" source={GROOVE_ART()} resizeMode="stretch" style={[styles.at, suit, groove]} {...a11yHidden()} />
    </View>
  );
}


const styles = StyleSheet.create({ at: { position: "absolute" }, clip: { overflow: "hidden" }, dark: { backgroundColor: Scrim.solid } });
