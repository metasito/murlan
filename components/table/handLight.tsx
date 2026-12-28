import { useCallback, useLayoutEffect, useMemo, useState, useSyncExternalStore, type RefObject } from "react";
import { StyleSheet, View, type ViewStyle } from "react-native";
import Animated, { ReduceMotion, useAnimatedReaction, useAnimatedStyle, withTiming, type SharedValue } from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { a11yHidden } from "@/lib/a11y";
import { usePrefersReducedMotion, useReduceFlashes } from "@/lib/accessibility";
import { inSteps, lightInSteps, useOwnedValue } from "@/lib/motion";
import { webDeps } from "@/lib/platform";
import { Hold, Layer, Motion } from "@/lib/theme";
import { fanClip, lightAt, lightPicture, VEILED, type LitFan, type Turned } from "./handLightModel";
import type { SettledSelection } from "./selectionLeaves";

/** The viewer's own lamp, how brightly it burns, whether any lamp does or is about to, and whether the light is on its way to this one. */
export interface ViewersLamp { at: SharedValue<number>; burns: boolean; mine: boolean }

/** What a hand laid out for its turn waits for before it comes nearer: the viewer's lamp, unless it is `free` to come without. */
export interface HandRise { lamp: SharedValue<number>; free: SharedValue<boolean> }

/** A hand waits for its lamp where it is `lit` for the viewer to play from and a lamp burns at all, once it is `asked` to come nearer. */
export function useHandRise(asked: boolean, lit: boolean, { at: lamp, burns, mine }: ViewersLamp): HandRise {
  const free = useOwnedValue(false);
  const due = asked && mine;
  useLayoutEffect(() => {
    free.set(!asked || !lit || !burns);
    if (!due) return;
    const id = setTimeout(() => free.set(true), Hold.lamp);
    return () => clearTimeout(id);
  }, [asked, due, lit, burns, free]);
  return useMemo(() => ({ lamp, free }), [lamp, free]);
}

interface HandLightProps {
  fan: LitFan | null;
  /** What a card of the hand still has to go to its larger size, 1 to 0: the light's only clock. */
  left: SharedValue<number> | undefined;
  /** The hand is to come nearer; its row is laid out for that; and it may have the light as it does. */
  asked: boolean;
  near: boolean;
  allowed: boolean;
  /** A chosen card's head stands out of the fan, where the light ends: it has none. */
  store: SettledSelection;
  /** The cards are out of their own shade, which this one takes over from. */
  lit: boolean;
  /** Puts it out; null while there is none. */
  outRef: RefObject<(() => void) | null>;
}

/** The lamp's light over the viewer's fan, from its foot to its head as the hand comes nearer: there only from the turn's beginning until the hand has come. */
export function HandLight({ fan, left, asked, near, allowed, store, lit, outRef }: HandLightProps) {
  const reduceMotion = usePrefersReducedMotion();
  const still = useReduceFlashes() || reduceMotion;
  const chosen = useSyncExternalStore(store.subscribe, () => store.get().ids.length > 0);
  const [was, setWas] = useState(asked);
  /** The fan as it waits its turn. */
  const [calm, setCalm] = useState(fan);
  const [on, setOn] = useState(false);
  if (asked !== was) {
    setWas(asked);
    setOn(asked && allowed && !still && !chosen);
  }
  if (on && chosen) setOn(false);
  if (!asked && calm !== fan) setCalm(fan);
  const goOut = useCallback(() => setOn(false), []);
  useLayoutEffect(() => {
    outRef.current = on ? goOut : null;
  }, [on, goOut, outRef]);
  return on && calm && fan && left && lit ? <Light from={calm} fan={fan} left={left} near={near} onGone={goOut} /> : null;
}

/** In how many steps its outline follows the cards: a soft shade ends there, half a point off at the ends of a wide fan. */
const OUTLINE_STEPS = 30;

const cut = ({ turn, ...box }: Turned): ViewStyle => ({ ...box, transform: [{ rotate: `${turn}deg` }] });

/** Laid out and painted once, for the hand as it waited `from`, and scaled up with it. */
function Light({ from: fan, fan: now, left, near, onGone }: { from: LitFan; fan: LitFan; left: SharedValue<number>; near: boolean; onGone: () => void }) {
  const rises = useOwnedValue(false);
  const gathers = useOwnedValue(VEILED);
  useLayoutEffect(() => gathers.set(withTiming(1, { duration: Motion.turnLight, reduceMotion: ReduceMotion.Never })), [gathers]);
  useAnimatedReaction(
    () => rises.get() && left.get() === 0,
    (gone) => {
      if (gone) scheduleOnRN(onGone);
    },
    webDeps([rises, left, onGone])
  );
  const { box, left: along, right: across, curve, light, h, band } = useMemo(() => {
    const { width, height, centre, reach, stops, band: at } = lightPicture(fan);
    const colours = stops.map(({ at: to, rgb, a }) => `rgba(${rgb.join(",")},${a.toFixed(4)}) ${(100 * to).toFixed(4)}%`);
    const clip = fanClip(fan);
    return {
      box: { left: fan.x, top: fan.top },
      left: cut(clip.left),
      right: cut(clip.right),
      curve: cut(clip.curve),
      light: { left: (clip.curve.width - width) / 2, width, height, backgroundImage: `radial-gradient(ellipse ${reach}px ${reach}px at ${width / 2}px ${centre}px, ${colours.join(", ")})` } as ViewStyle,
      h: fan.h,
      band: at,
    };
  }, [fan]);
  // Set in the commit, as a card's own turn is: a worklet that captured it would draw the light in the hand's new box by the old one's measure for a frame.
  const to = useOwnedValue({ x: 0, y: 0, dy: 0, w: 0, h: 0 });
  // After the cards' own effects, which send `left` on its way.
  useLayoutEffect(() => {
    to.set({ x: now.x - fan.x, y: now.top - fan.top, dy: fan.zoneTop - now.zoneTop, w: now.w / fan.w - 1, h: now.cardH / fan.cardH - 1 });
    rises.set(near);
  }, [near, rises, to, now, fan]);
  const grows = useAnimatedStyle(() => {
    const k = rises.get() ? inSteps(left.get(), OUTLINE_STEPS) : 0;
    const { x, y, dy, w, h: tall } = to.get();
    return { transform: [{ translateX: x }, { translateY: y + dy * k }, { scaleX: 1 + w * (1 - k) }, { scaleY: 1 + tall * (1 - k) }] };
  });
  const passes = useAnimatedStyle(() => {
    const { y, opacity } = lightAt(rises.get() ? 1 - left.get() : 0, h);
    return { opacity: lightInSteps(opacity * gathers.get()), transform: [{ translateY: y - band }] };
  });
  return (
    <Animated.View testID="hand-lamplight" style={[styles.fan, box, grows]} {...a11yHidden()}>
      <View style={[styles.cut, along]}>
        <View style={[styles.cut, across]}>
          <View style={[styles.cut, styles.curve, curve]}>
            <Animated.View style={[styles.light, light, passes]} />
          </View>
        </View>
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  /** Over every card of the hand, and under one that is held. */
  fan: { position: "absolute", zIndex: Layer.held - 1, width: 0, height: 0, pointerEvents: "none" },
  cut: { position: "absolute", overflow: "hidden", transformOrigin: "0 0" },
  curve: { borderTopLeftRadius: "50%", borderTopRightRadius: "50%" },
  light: { position: "absolute", top: 0 },
});
