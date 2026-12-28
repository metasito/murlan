import { useCallback, useLayoutEffect, useMemo, useState, type RefObject } from "react";
import { StyleSheet, View, type ViewStyle } from "react-native";
import Animated, { ReduceMotion, useAnimatedReaction, useAnimatedStyle, withTiming, type SharedValue } from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { a11yHidden } from "@/lib/a11y";
import { usePrefersReducedMotion } from "@/lib/accessibility";
import { lightInSteps, useOwnedValue } from "@/lib/motion";
import { webDeps } from "@/lib/platform";
import { Layer, Motion } from "@/lib/theme";
import { fanClip, lightAt, lightPicture, VEILED, type LitFan, type Turned } from "./handLightModel";

/** The viewer's own lamp, how brightly it burns, and whether any lamp does or is about to. */
export interface ViewersLamp { at: SharedValue<number>; burns: boolean }

/** Whether the hand is as near as on the turn: once `asked`, it stays where it is until the viewer's lamp comes, if it is `lit` for them to play from and a lamp burns at all. */
export function useHandRise(asked: boolean, lit: boolean, { at: lamp, burns }: ViewersLamp): { near: boolean; waits: boolean } {
  const reduceMotion = usePrefersReducedMotion();
  const [came, setCame] = useState(asked);
  const near = asked && (came || !lit || reduceMotion);
  if (near !== came) setCame(near);
  const waits = asked && !near;
  // Out of the frame the lamp came in: committed in it, a browser would show the cards large for one frame before their way there begins.
  const come = useCallback(() => void setTimeout(() => setCame(true), 0), []);
  useAnimatedReaction(
    () => waits && (!burns || lamp.get() > 0),
    (comes) => {
      if (comes) scheduleOnRN(come);
    },
    webDeps([waits, burns, lamp, come])
  );
  return { near, waits };
}

interface HandLightProps {
  fan: LitFan | null;
  /** What a card of the hand still has to go to its larger size, 1 to 0: the light's only clock. */
  left: SharedValue<number> | undefined;
  /** The hand is about to come nearer; and it has come, or is on its way. */
  waits: boolean;
  near: boolean;
  /** Puts it out; null while there is none. */
  outRef: RefObject<(() => void) | null>;
}

/** The lamp's light over the viewer's fan, from its foot to its head as the hand comes nearer: there only from the turn's beginning until the hand has come. */
export function HandLight({ fan, left, waits, near, outRef }: HandLightProps) {
  const [was, setWas] = useState(waits);
  const [on, setOn] = useState(waits);
  if (waits !== was) {
    setWas(waits);
    if (waits) setOn(true);
  }
  if (on && !waits && !near) setOn(false);
  useLayoutEffect(() => {
    outRef.current = on ? () => setOn(false) : null;
  }, [on, outRef]);
  return on && fan && left ? <Light fan={fan} left={left} near={near} onGone={setOn} /> : null;
}

const cut = ({ turn, ...box }: Turned): ViewStyle => ({ ...box, transform: [{ rotate: `${turn}deg` }] });

function Light({ fan: now, left, near, onGone }: { fan: LitFan; left: SharedValue<number>; near: boolean; onGone: (on: false) => void }) {
  // Laid out and painted once, for the hand as it waits, and scaled up with it.
  const [fan] = useState(now);
  const rises = useOwnedValue(false);
  const gathers = useOwnedValue(VEILED);
  useLayoutEffect(() => gathers.set(withTiming(1, { duration: Motion.turnLight, reduceMotion: ReduceMotion.Never })), [gathers]);
  useAnimatedReaction(
    () => rises.get() && left.get() === 0,
    (gone) => {
      if (gone) scheduleOnRN(onGone, false);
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
    const k = rises.get() ? left.get() : 0;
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
