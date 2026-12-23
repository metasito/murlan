import { memo, useEffect, useMemo, useRef } from "react";
import { Image, Platform, StyleSheet, View, type ViewStyle } from "react-native";
import { Asset } from "expo-asset";
import Animated, { Easing, useAnimatedStyle, withSequence, withTiming } from "react-native-reanimated";
import { BACK_ART } from "@/components/CardView";
import { handShift, heldFan, REST, type HeldBack, type HeldFan } from "@/components/fanGeometry";
import { drawnDisc, type OpponentSide } from "@/components/seatLayout";
import { a11yHidden } from "@/lib/a11y";
import { usePrefersReducedMotion } from "@/lib/accessibility";
import { cardBackField, useCardBackId, type CardBackId } from "@/lib/cosmetics";
import { useOwnedValue } from "@/lib/motion";
import { motionMs } from "@/lib/theme";
import { fanBacks } from "./cardRects";
import { beatFor, type HandState } from "./handBeats";
import { useCardGroupRects, useCardTable } from "./useCardRects";

// Lengths are in the mockup's units (#2192): px of a 42-point-tall back, scaled by `s`.
const EDGE_INK = "255,246,228";
const SHADE_INK = "4,8,16";
const SEAM_INK = "2,5,10";
const CONTACT = "rgba(0,0,0,.55)";
const UNIT_H = 42;
const RADIUS = 2.4;

const WEB = Platform.OS === "web";
/** The lamp on a back, from its dimmest to its brightest, and how far across the back it falls off. */
const GLOW = WEB ? { least: 0.42, spec: 1.1, most: 0.64 } : { least: 0.2, spec: 1, most: 0.6 };
const GLOW_HALF = 45;
const LAMP = [255, 240, 214];

/**
 * The lamp's colour at a strength. The web dodges it over the art, which raises ink and field together as light does.
 * React Native blends no gradient, so native lays the back's own colour on thinly: a white light there greys it.
 */
const lamp = (level: number, field: string) => {
  const of = WEB ? LAMP.map((c) => Math.round(c * level)) : [1, 3, 5].map((i) => parseInt(field.slice(i, i + 2), 16));
  return `rgba(${of.join(",")},${WEB ? 1 : level.toFixed(3)})`;
};

/**
 * A back's paint layers, top first, the lamp last. Only the hand's two outer edges and the cards' tops catch a crisp light:
 * between neighbours is a dark seam, since thirteen lit edges read as wire and hide the art. All gradients, none stopping hard:
 * a card on the felt carries no shadow of its own (`tests/native/tableCards.test.tsx`), a border reads as a second frame
 * (`tests/e2e/cardScale.spec.ts`), and a hard stop under a point wide lands on different device pixels at DPR 2 and 3
 * (`tests/e2e/tableDpr3.spec.ts`).
 */
function layers({ light, h }: HeldBack, at: "back" | "between" | "front", mirrored: boolean, field: string): string[] {
  const s = h / UNIT_H;
  const { dark, spec, angle, at: across } = light ?? { dark: 0, spec: 0, angle: 115, at: 50 };
  const from = (to: string, ink: string, alpha: number, wide: number) => `linear-gradient(${to}, rgba(${ink},${alpha}), rgba(${ink},0) ${wide * s}px)`;
  const free = mirrored ? "to left" : "to right";
  const shade = `rgba(${SHADE_INK},${dark.toFixed(3)})`;
  const dim = lamp(GLOW.least, field);
  return [
    at === "between" ? from(free, SEAM_INK, 0.95, 1.5) : from(free, EDGE_INK, at === "front" ? 0.9 : 0.6, 1.3),
    from("to bottom", EDGE_INK, 0.6, 1),
    "linear-gradient(to bottom, rgba(0,0,0,0) 40%, rgba(0,0,0,.5))",
    `linear-gradient(${shade}, ${shade})`,
    `linear-gradient(${angle}deg, ${dim} ${(across - GLOW_HALF).toFixed(1)}%, ${lamp(Math.min(GLOW.most, GLOW.least + GLOW.spec * spec), field)} ${across.toFixed(1)}%, ${dim} ${(across + GLOW_HALF).toFixed(1)}%)`,
  ];
}

/** Where a back stands: its box on the hand's grip, turned there by its whole baked chain. */
function placed(back: HeldBack): ViewStyle {
  return {
    position: "absolute",
    left: -back.origin.x,
    top: -back.origin.y,
    width: back.w,
    height: back.h,
    transformOrigin: [back.origin.x, back.origin.y, 0],
    // React Native Web writes `matrix` as a 2D `matrix()`; the 16 numbers are CSS's `matrix3d`.
    transform: [WEB ? ({ matrix3d: back.matrix } as never) : { matrix: back.matrix }],
  } as ViewStyle;
}

interface BackProps { id: string; back: HeldBack; paint: string[]; fill: string; zIndex: number }

/** Web: one element per back, its art and every light in its stacked backgrounds, the lamp dodged over the art. */
function WebBack({ id, back, paint, fill, art, zIndex }: BackProps & { art: string }) {
  const style = {
    ...placed(back),
    zIndex,
    borderRadius: (RADIUS * back.h) / UNIT_H,
    backgroundColor: fill,
    backgroundImage: [...paint, `url(${art})`].join(", "),
    backgroundSize: "100% 100%",
    backgroundRepeat: "no-repeat",
    backgroundBlendMode: [...paint.map((_, i) => (i === paint.length - 1 ? "color-dodge" : "normal")), "normal"].join(", "),
  } as ViewStyle;
  return <View testID="seat-back" nativeID={`card-${id}`} style={style} />;
}

/** Native: the art, and one overlay carrying the light; React Native's gradients take no image layer. */
function NativeBack({ id, back, paint, fill, art, zIndex }: BackProps & { art: number }) {
  const round = { borderRadius: (RADIUS * back.h) / UNIT_H };
  return (
    <View testID="seat-back" nativeID={`card-${id}`} style={[placed(back), round, { zIndex, backgroundColor: fill }]}>
      <Image source={art} style={[StyleSheet.absoluteFill, round]} resizeMode="stretch" {...a11yHidden()} />
      <View style={[StyleSheet.absoluteFill, round, { backgroundImage: paint.join(", ") } as ViewStyle]} />
    </View>
  );
}

const webArt = (id: CardBackId) => `"${Asset.fromModule(BACK_ART[id]()).uri}"`;

/** The backs and the shadow under the grip: every back's transform and light is decided once per count (`heldFan`). */
const Backs = memo(function Backs({ fan, side }: { fan: HeldFan; side: OpponentSide }) {
  const backId = useCardBackId();
  const { art, field } = useMemo(() => {
    return { art: WEB ? webArt(backId) : BACK_ART[backId](), field: cardBackField(backId) };
  }, [backId]);
  const { contact, backs, mirrored } = fan;
  return (
    <>
      {contact && (
        <View
          testID="seat-fan-contact"
          style={{ position: "absolute", left: -contact.w / 2, top: -contact.h / 2, width: contact.w, height: contact.h, backgroundImage: `radial-gradient(closest-side, ${CONTACT}, transparent)` } as ViewStyle}
        />
      )}
      {backs.map((back, i) => {
        const at = i === backs.length - 1 ? "front" : i === 0 ? "back" : "between";
        const props = { id: `fan:${side}:${i}`, back, paint: layers(back, at, mirrored, field[0]), fill: field[2], zIndex: i };
        return typeof art === "string" ? <WebBack key={i} {...props} art={art} /> : <NativeBack key={i} {...props} art={art} />;
      })}
    </>
  );
});

/** The seat's beats as the hand's live pose, each from wherever the last one stands, and always back to rest. */
function useHandBeats({ held, dealing, onTurn, passed }: HandState) {
  const lift = useOwnedValue(REST.lift);
  const open = useOwnedValue(REST.open);
  const reduceMotion = usePrefersReducedMotion();
  const last = useRef<HandState | null>(null);
  useEffect(() => {
    const now = { held, dealing, onTurn, passed };
    const was = last.current;
    last.current = now;
    const beat = was && !reduceMotion ? beatFor(was, now) : null;
    if (!beat) return;
    const out = { duration: motionMs(beat.out, reduceMotion), easing: Easing.out(Easing.cubic) };
    const back = { duration: motionMs(beat.back, reduceMotion), easing: Easing.inOut(Easing.cubic) };
    lift.set(withSequence(withTiming(beat.lift, out), withTiming(REST.lift, back)));
    open.set(withSequence(withTiming(beat.open, out), withTiming(REST.open, back)));
  }, [held, dealing, onTurn, passed, reduceMotion, lift, open]);
  return { lift, open };
}

/** A seat's hand of `count` backs, laid out in its ring's own box and drawn from the ring's centre, pinched at its grip. */
export function HeldHand({ count, side, scale, ...state }: HandState & { count: number; side: OpponentSide; scale: number }) {
  const fan = useMemo(() => heldFan(side, count, scale), [side, count, scale]);
  const table = useCardTable();
  const ring = table?.seats[side];
  const { lift, open } = useHandBeats(state);
  // Drawn, published to the felt and thrown from by one pose, so no shadow or card in flight parts from the hand.
  const poses = table?.poses;
  useEffect(() => {
    if (!poses) return;
    const now = () => ({ lift: lift.get(), open: open.get() });
    poses.set(side, now);
    return () => {
      if (poses.get(side) === now) poses.delete(side);
    };
  }, [poses, side, lift, open]);
  const { grip, contact, backs } = fan;
  useCardGroupRects(table, `fan:${side}:`, [lift, open], () => {
    "worklet";
    return ring && contact ? fanBacks({ x: ring.x + grip.x, y: ring.y + grip.y }, backs, handShift(side, { lift: lift.value, open: open.value }, scale)) : [];
  });
  const posed = useAnimatedStyle(() => {
    const { x, y, sx, sy } = handShift(side, { lift: lift.value, open: open.value }, scale);
    return { transform: [{ translateX: x }, { translateY: y }, { scaleX: sx }, { scaleY: sy }] };
  });
  return (
    <Animated.View
      testID="seat-hand"
      pointerEvents="none"
      style={[styles.grip, { left: drawnDisc(scale) / 2 + grip.x, top: drawnDisc(scale) / 2 + grip.y }, posed]}
      {...a11yHidden()}
    >
      <Backs fan={fan} side={side} />
    </Animated.View>
  );
}

const styles = StyleSheet.create({ grip: { position: "absolute", width: 0, height: 0 } });
