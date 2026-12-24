import { useEffect, useState, type ReactNode } from "react";
import { Image, StyleSheet, View } from "react-native";
import Animated, { Easing, ReduceMotion, useAnimatedReaction, useAnimatedStyle, useSharedValue, withTiming, type SharedValue } from "react-native-reanimated";
import type { Rect, TableLayout } from "@/components/tableLayout";
import type { FlyDirection } from "@/components/seatLayout";
import { landingLight, type ImpactTier } from "@/components/impact";
import { a11yHidden } from "@/lib/a11y";
import { usePrefersReducedMotion } from "@/lib/accessibility";
import type { TableFeltId } from "@/lib/cosmetics";
import { useOwnedValue } from "@/lib/motion";
import { webDeps } from "@/lib/platform";
import { Motion, motionMs, Scrim, TablePlain } from "@/lib/theme";
import { useCloth } from "./cloth";
import type { LandingSignal } from "./useFlightClock";
import { useLandingReaction } from "./useLandingReaction";

/** The table seen from above in its room, one picture per cloth (docs/adr/0024-the-table-surface.md). */
const PICTURE: Record<TableFeltId, () => number> = {
  verde: () => require("../../assets/images/table/cloth_verde.webp") as number,
  blu: () => require("../../assets/images/table/cloth_blu.webp") as number,
  bordeaux: () => require("../../assets/images/table/cloth_bordeaux.webp") as number,
  rosso: () => require("../../assets/images/table/cloth_rosso.webp") as number,
  notte: () => require("../../assets/images/table/cloth_notte.webp") as number,
  petrolio: () => require("../../assets/images/table/cloth_petrolio.webp") as number,
};

/** The picture's size, and in it the rim's left and top edges, width and corner, its cloth's inset, and the carved suit's middle and size, all in the picture's own units. */
const ART = { w: 1000, h: 880, rimX: 212, rimY: 128, rimW: 576, corner: 102, rim: 14, suitY: 136, suitW: 185, suitH: 199 };

/** The cloth inside its rim, in the window, with the corner of its top two. */
export function clothOf(rim: Rect): Rect & { corner: number } {
  const unit = rim.w / ART.rimW;
  const inset = ART.rim * unit;
  return { x: rim.x + inset, y: rim.y + inset, w: rim.w - 2 * inset, h: rim.h - inset, corner: (ART.corner - ART.rim) * unit };
}

/** The table under the game: its room and cloth in plain colour, and over them the picture once it has loaded. */
export function TablePicture({ rim, rise, children }: { rim: Rect; /** While it comes up from under a room. */ rise?: object; children?: ReactNode }) {
  const id = useCloth();
  const unit = rim.w / ART.rimW;
  const corner = ART.corner * unit;
  const { room, cloth } = TablePlain[id];
  return (
    <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: room }, rise]}>
      <View testID="table-cloth" style={[styles.at, { left: rim.x, top: rim.y, width: rim.w, height: rim.h, borderTopLeftRadius: corner, borderTopRightRadius: corner, backgroundColor: cloth }]} />
      <Image
        testID="table-picture"
        source={PICTURE[id]()}
        resizeMode="stretch"
        style={[styles.at, { left: rim.x - ART.rimX * unit, top: rim.y - ART.rimY * unit, width: ART.w * unit, height: ART.h * unit }]}
        {...a11yHidden()}
      />
      {children}
    </Animated.View>
  );
}

const SUIT_LIGHT_FOR = Motion.landing.bombLight;

const LIGHT: Record<TableFeltId, { seat: () => number; hand: () => number; suit: () => number }> = {
  verde: {
    seat: () => require("../../assets/images/table/light_turn_verde.webp") as number,
    hand: () => require("../../assets/images/table/light_hand_verde.webp") as number,
    suit: () => require("../../assets/images/table/light_suit_verde.webp") as number,
  },
  blu: {
    seat: () => require("../../assets/images/table/light_turn_blu.webp") as number,
    hand: () => require("../../assets/images/table/light_hand_blu.webp") as number,
    suit: () => require("../../assets/images/table/light_suit_blu.webp") as number,
  },
  bordeaux: {
    seat: () => require("../../assets/images/table/light_turn_bordeaux.webp") as number,
    hand: () => require("../../assets/images/table/light_hand_bordeaux.webp") as number,
    suit: () => require("../../assets/images/table/light_suit_bordeaux.webp") as number,
  },
  rosso: {
    seat: () => require("../../assets/images/table/light_turn_rosso.webp") as number,
    hand: () => require("../../assets/images/table/light_hand_rosso.webp") as number,
    suit: () => require("../../assets/images/table/light_suit_rosso.webp") as number,
  },
  notte: {
    seat: () => require("../../assets/images/table/light_turn_notte.webp") as number,
    hand: () => require("../../assets/images/table/light_hand_notte.webp") as number,
    suit: () => require("../../assets/images/table/light_suit_notte.webp") as number,
  },
  petrolio: {
    seat: () => require("../../assets/images/table/light_turn_petrolio.webp") as number,
    hand: () => require("../../assets/images/table/light_hand_petrolio.webp") as number,
    suit: () => require("../../assets/images/table/light_suit_petrolio.webp") as number,
  },
};

const GLIDE = Easing.inOut(Easing.quad);

/** The light that says whose turn it is: one glides to the seat `on` the move, and gives way to a warmer one under the viewer's hand. */
export function TurnLight({ places, on }: { places: TableLayout["turnLight"]; on: FlyDirection | null }) {
  const reduceMotion = usePrefersReducedMotion();
  const light = LIGHT[useCloth()];
  const [lastOn, setLastOn] = useState(on ?? "bottom");
  if (on !== null && on !== lastOn) setLastOn(on);
  const home = places.top;
  const to = { x: places[lastOn].x + places[lastOn].w / 2 - home.x - home.w / 2, y: places[lastOn].y + places[lastOn].h / 2 - home.y - home.h / 2 };
  const x = useOwnedValue(to.x);
  const y = useOwnedValue(to.y);
  const seat = useOwnedValue(on !== null && on !== "bottom" ? 1 : 0);
  const hand = useOwnedValue(on === "bottom" ? 1 : 0);
  useEffect(() => {
    const timing = { duration: motionMs("turnLight", reduceMotion), easing: GLIDE, reduceMotion: ReduceMotion.Never };
    x.set(withTiming(to.x, timing));
    y.set(withTiming(to.y, timing));
    seat.set(withTiming(on !== null && on !== "bottom" ? 1 : 0, timing));
    hand.set(withTiming(on === "bottom" ? 1 : 0, timing));
  }, [on, to.x, to.y, reduceMotion, x, y, seat, hand]);
  const seatStyle = useAnimatedStyle(() => ({ opacity: seat.value, transform: [{ translateX: x.value }, { translateY: y.value }] }));
  const handStyle = useAnimatedStyle(() => ({ opacity: hand.value }));
  return (
    <>
      <Animated.Image testID="turn-light" source={light.seat()} resizeMode="stretch" style={[styles.at, boxOf(home), seatStyle]} {...a11yHidden()} />
      <Animated.Image testID="hand-light" source={light.hand()} resizeMode="stretch" style={[styles.at, boxOf(places.bottom), handStyle]} {...a11yHidden()} />
    </>
  );
}

/** Milliseconds since the last landing, held once `ms` have passed, with its tier. */
function useLandingClock(landing: SharedValue<LandingSignal>, ms: number) {
  const reduceMotion = usePrefersReducedMotion();
  const elapsed = useOwnedValue(ms);
  const tier = useSharedValue<ImpactTier>("single");
  useLandingReaction(landing, (l) => {
    "worklet";
    if (reduceMotion || l.catchUp) return;
    tier.set(l.tier);
    elapsed.set(0);
    elapsed.set(withTiming(ms, { duration: ms, easing: Easing.linear, reduceMotion: ReduceMotion.Never }));
  });
  return { elapsed, tier };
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

/** Light on the cloth as a play lands or stands ready to: out of the carved suit, a breath for most and for a deal, and for a bomb one that swells to the cloth's edge; none of it leaves the cloth. */
export function ClothLight({ rim, landing, armed, deal }: { rim: Rect; landing: SharedValue<LandingSignal>; armed: SharedValue<boolean>; /** The deal's clock, and when on it the first card leaves. */ deal: { clock: SharedValue<number>; startMs: number } }) {
  const reduceMotion = usePrefersReducedMotion();
  const answer = motionMs("tap", reduceMotion);
  const light = LIGHT[useCloth()];
  const ready = useOwnedValue(0);
  useAnimatedReaction(
    () => armed.value,
    (now, prev) => {
      if (now !== prev) ready.set(withTiming(now ? READY_LIGHT : 0, { duration: answer, reduceMotion: ReduceMotion.Never }));
    },
    webDeps([armed, ready, answer])
  );
  const { elapsed, tier } = useLandingClock(landing, SUIT_LIGHT_FOR);
  const { clock: dealt, startMs } = deal;
  const style = useAnimatedStyle(() => {
    const { opacity, scale } = landingLight(elapsed.value, tier.value);
    const breath = dealt.value > startMs ? landingLight(dealt.value - startMs, DEAL_BREATH).opacity : 0;
    return { opacity: Math.max(opacity, breath, ready.value), transform: [{ scale }] };
  });
  const unit = rim.w / ART.rimW;
  const cloth = clothOf(rim);
  return (
    <View
      testID="suit-light-cloth"
      style={[styles.at, styles.clip, { ...boxOf(cloth), borderTopLeftRadius: cloth.corner, borderTopRightRadius: cloth.corner }]}
    >
      <Animated.Image
        testID="suit-light"
        source={light.suit()}
        resizeMode="stretch"
        style={[
          styles.at,
          { left: cloth.w / 2 - (ART.suitW * unit) / 2, top: rim.y - cloth.y + (ART.suitY - ART.suitH / 2) * unit, width: ART.suitW * unit, height: ART.suitH * unit },
          style,
        ]}
        {...a11yHidden()}
      />
    </View>
  );
}

const boxOf = ({ x, y, w, h }: Rect) => ({ left: x, top: y, width: w, height: h });

const styles = StyleSheet.create({ at: { position: "absolute" }, clip: { overflow: "hidden" }, dark: { backgroundColor: Scrim.solid } });
