import { useCallback, useLayoutEffect, useMemo, useState, useSyncExternalStore, type RefObject } from "react";
import { StyleSheet, View, type ViewStyle } from "react-native";
import Animated, { ReduceMotion, useAnimatedReaction, useAnimatedStyle, withTiming, type SharedValue } from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { a11yHidden } from "@/lib/a11y";
import { usePrefersReducedMotion, useReduceFlashes } from "@/lib/accessibility";
import { inSteps, lightInSteps, useOwnedValue } from "@/lib/motion";
import { webDeps } from "@/lib/platform";
import { Hold, Layer, Motion } from "@/lib/theme";
import { fanClip, lightAt, lightFrom, lightPicture, VEILED, type LightFrom, type LitFan, type Turned } from "./handLightModel";
import type { FlyDirection } from "../seatLayout";
import type { Lamps } from "./lamps";
import type { SettledSelection } from "./selectionLeaves";

/** The table's lamps, whether any burns or is about to, and whether the light is on its way to the viewer's own. */
export interface ViewersLamp { lamps: TurnLamps; burns: boolean; mine: boolean }
export type TurnLamps = Pick<Lamps, FlyDirection | "pass">

/** What a hand laid out for its turn waits for before it comes nearer: the viewer's lamp, unless it is `free` to come without. */
export interface HandRise { lamps: TurnLamps; free: SharedValue<boolean> }

/** A hand waits for its lamp where it is `lit` for the viewer to play from and a lamp burns at all, once it is `asked` to come nearer. */
export function useHandRise(asked: boolean, lit: boolean, { lamps, burns, mine }: ViewersLamp): HandRise {
  const free = useOwnedValue(false);
  const due = asked && mine;
  useLayoutEffect(() => {
    free.set(!asked || !lit || !burns);
    if (!due) return;
    const id = setTimeout(() => free.set(true), Hold.lamp);
    return () => clearTimeout(id);
  }, [asked, due, lit, burns, free]);
  return useMemo(() => ({ lamps, free }), [lamps, free]);
}

interface HandLightProps {
  fan: LitFan | null;
  /** What a card of the hand still has to go to its larger size, 1 to 0: the light's only clock. */
  left: SharedValue<number> | undefined;
  rise: HandRise | undefined;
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

/** The lamp's light over the viewer's fan, from the seat it leaves to the fan's middle as the hand comes nearer. It rests there until the hand is touched or the turn ends. */
export function HandLight({ fan, left, rise, asked, near, allowed, store, lit, outRef }: HandLightProps) {
  const reduceMotion = usePrefersReducedMotion();
  const still = useReduceFlashes() || reduceMotion;
  const chosen = useSyncExternalStore(store.subscribe, () => store.get().ids.length > 0);
  const [was, setWas] = useState(asked);
  /** The fan as it waits its turn. */
  const [calm, setCalm] = useState(fan);
  const [on, setOn] = useState(false);
  const [fades, setFades] = useState(false);
  if (asked !== was) {
    setWas(asked);
    setOn(asked && allowed && !still && !chosen);
    setFades(false);
  }
  if (on && chosen && !fades) setFades(true);
  /** The fan as it is laid out for the turn: laid out anew, as in a window of another size, it is no longer the one the light was cut for. */
  const [laid, setLaid] = useState<LitFan | null>(null);
  const lies = on && near ? fan : null;
  if (laid !== lies) {
    setLaid(lies);
    if (laid && lies) setOn(false);
  }
  if (!asked && calm !== fan) setCalm(fan);
  const goOut = useCallback(() => setFades(true), []);
  const gone = useCallback(() => setOn(false), []);
  useLayoutEffect(() => {
    outRef.current = on ? goOut : null;
  }, [on, goOut, outRef]);
  const side = useOwnedValue<LightFrom | null>(null);
  useAnimatedReaction(
    () => {
      const k = left?.get() ?? 0;
      // On its way it keeps the side it came from, though its lamp has long left that.
      if (!rise || (k > 0 && k < 1)) return undefined;
      const { pass, bottom, right, top, left: over } = rise.lamps;
      return lightFrom(pass.get(), { bottom: bottom.get(), right: right.get(), top: top.get(), left: over.get() });
    },
    (from) => {
      if (from !== undefined) side.set(from);
    },
    webDeps([left, rise, side])
  );
  return on && calm && fan && left && lit ? <Light calm={calm} fan={fan} left={left} side={side} near={near} fades={fades} onGone={gone} /> : null;
}

/** In how many steps its outline follows the cards: a soft shade ends there, half a point off at the ends of a wide fan. */
const OUTLINE_STEPS = 30;

const cut = ({ turn, ...box }: Turned): ViewStyle => ({ ...box, transform: [{ rotate: `${turn}deg` }] });

/**
 * `box` with its two upper corners as round as they can be, and what lies in it as if it were not there. A circle made flatter
 * and not `50%` of two corners, which iOS would cut by a mask (`isMasked`, tests/native/clippedShadow.test.tsx). Its lower
 * corners are under the box's foot.
 */
function vault({ turn, left, top, width, height }: Turned): { round: ViewStyle; level: ViewStyle } {
  return {
    round: { left, top, width, height: 1.5 * width, borderRadius: width / 2, transform: [{ rotate: `${turn}deg` }, { scaleY: height / width }] },
    level: { width, height, transform: [{ scaleY: width / height }] },
  };
}

/** Laid out and painted once, for the hand as it waited its turn, `calm`, and scaled up with it: at rest nothing of it is written. */
function Light({ calm: fan, fan: now, left, side, near, fades, onGone }: { calm: LitFan; fan: LitFan; left: SharedValue<number>; side: SharedValue<LightFrom | null>; near: boolean; fades: boolean; onGone: () => void }) {
  const rises = useOwnedValue(false);
  const gathers = useOwnedValue(VEILED);
  // Out in the time a touched hand takes to come near, and all but gone before a card has risen out of the fan it is cut for.
  useLayoutEffect(() => {
    if (!fades) return gathers.set(withTiming(1, { duration: Motion.turnLight, reduceMotion: ReduceMotion.Never }));
    gathers.set(
      withTiming(0, { duration: Motion.handResize, reduceMotion: ReduceMotion.Never }, (done) => {
        "worklet";
        if (done) scheduleOnRN(onGone);
      })
    );
  }, [fades, gathers, onGone]);
  const { box, left: along, right: across, round, level, light, w: wide, h } = useMemo(() => {
    const { width, height, x, y, reach, stops } = lightPicture(fan);
    const colours = stops.map(({ at: to, rgb, a }) => `rgba(${rgb.join(",")},${a.toFixed(4)}) ${(100 * to).toFixed(4)}%`);
    const clip = fanClip(fan);
    return {
      box: { left: fan.x, top: fan.top },
      left: cut(clip.left),
      right: cut(clip.right),
      ...vault(clip.curve),
      light: { left: clip.curve.width / 2 - x, top: -y, width, height, backgroundImage: `radial-gradient(ellipse ${reach}px ${reach}px at ${x}px ${y}px, ${colours.join(", ")})` } as ViewStyle,
      w: fan.w,
      h: fan.h,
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
    const { x, y } = lightAt(rises.get() ? 1 - left.get() : 0, wide, h, side.get());
    return { opacity: lightInSteps(gathers.get()), transform: [{ translateX: x }, { translateY: y }] };
  });
  return (
    <Animated.View testID="hand-lamplight" style={[styles.fan, box, grows]} {...a11yHidden()}>
      <View style={[styles.cut, along]}>
        <View style={[styles.cut, across]}>
          <View style={[styles.cut, round]}>
            <View style={[styles.level, level]}>
              <Animated.View style={[styles.light, light, passes]} />
            </View>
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
  level: { position: "absolute", left: 0, top: 0, transformOrigin: "0 0" },
  light: { position: "absolute" },
});
