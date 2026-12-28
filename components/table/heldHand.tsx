import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Platform, StyleSheet, type ViewStyle } from "react-native";
import Animated, { Easing, ReduceMotion, useAnimatedStyle, useDerivedValue, withSequence, withTiming } from "react-native-reanimated";
import { scheduleOnUI } from "react-native-worklets";
import { between, handShift, heldFan, reachOf, REST, shifted, stayed, stoodIn, type HeldFan } from "@/components/fanGeometry";
import { keyScale, seatDisc, type OpponentSide } from "@/components/seatLayout";
import { a11yHidden } from "@/lib/a11y";
import { usePrefersReducedMotion } from "@/lib/accessibility";
import { useCardBackId } from "@/lib/cosmetics";
import { inPixels, useOwnedValue } from "@/lib/motion";
import { Layer, motionMs } from "@/lib/theme";
import { fanBacks } from "./cardRects";
import { beatFor, type HandState } from "./handBeats";
import { SeatBack } from "./seatBack";
import { useCardGroupRects, useCardTable } from "./useCardRects";
import { boxStyle } from "@/components/boxStyle";
import { evenly } from "@/lib/evenly";

/** iOS draws a view in perspective soft for as long as one it stands in is scaled: there each back takes the hand's scale into its own transform. */
const EACH_NEARER = Platform.OS === "ios";

/** How far up a hand is held while its seat is on move. */
const HELD_READY = 1;

/** The seat's beats as the hand's live pose, each from wherever the last one stands, and back to how it stands: held up while its seat is on move, down once it has passed. */
function useHandBeats({ held, dealing, onTurn, passed }: HandState) {
  const stands = onTurn ? HELD_READY : REST.lift;
  const lift = useOwnedValue(stands);
  const low = useOwnedValue(passed ? 1 : REST.low);
  const reduceMotion = usePrefersReducedMotion();
  const last = useRef<HandState | null>(null);
  useEffect(() => {
    const now = { held, dealing, onTurn, passed };
    const was = last.current;
    last.current = now;
    if (was && was.passed !== passed) low.set(withTiming(passed ? 1 : REST.low, { duration: motionMs("shift", reduceMotion), easing: Easing.out(Easing.cubic), reduceMotion: ReduceMotion.Never }));
    const beat = was && !reduceMotion ? beatFor(was, now) : null;
    if (!beat) {
      if (was && was.onTurn !== onTurn) lift.set(withTiming(stands, { duration: motionMs("shift", reduceMotion), easing: Easing.out(Easing.cubic), reduceMotion: ReduceMotion.Never }));
      return;
    }
    const out = { duration: motionMs(beat.out, reduceMotion), easing: Easing.out(Easing.cubic), reduceMotion: ReduceMotion.Never };
    const back = { duration: motionMs(beat.back, reduceMotion), easing: Easing.inOut(Easing.cubic), reduceMotion: ReduceMotion.Never };
    lift.set(withSequence(withTiming(beat.lift, out), withTiming(stands, back)));
  }, [held, dealing, onTurn, passed, stands, reduceMotion, lift, low]);
  return { lift, low };
}

/**
 * Where each back still held stood before cards last left the hand, how far they have closed up since, and each back's key:
 * one that stays is the same view, so the frame before its animated style takes the new hand up still shows it where it stood.
 */
function useClosingUp(fan: HeldFan, dealing: boolean) {
  const [shown, setShown] = useState(fan);
  const [keys, setKeys] = useState(() => fan.backs.map((_, i) => i));
  const [left, setLeft] = useState<ReturnType<typeof stoodIn> | null>(null);
  const reduceMotion = usePrefersReducedMotion();
  const closed = useOwnedValue(1);
  if (fan !== shown) {
    setShown(fan);
    const more = fan.backs.length - keys.length;
    const next = Math.max(-1, ...keys) + 1;
    if (more < 0) setKeys(stayed(keys, fan.backs.length));
    else if (more > 0) setKeys([...keys, ...Array.from({ length: more }, (_, i) => next + i)]);
    setLeft(!dealing && !reduceMotion && fan.scale === shown.scale && fan.backs.length < shown.backs.length ? stoodIn(shown, fan) : null);
  }
  // Before the paint, which would otherwise show the hand closed for a frame.
  useLayoutEffect(() => {
    if (left) closed.set(0);
  }, [left, closed]);
  // In the queue each back's animated style takes the new hand up through, and behind it: set from here it would be a step ahead of them on web, and the hand would jump.
  useEffect(() => {
    if (!left) return;
    const duration = motionMs("shift", reduceMotion);
    scheduleOnUI(() => {
      "worklet";
      closed.value = withTiming(1, { duration, easing: Easing.out(Easing.cubic), reduceMotion: ReduceMotion.Never });
    });
  }, [left, reduceMotion, closed]);
  return { left, closed, keys };
}

/**
 * The first `count` backs of a seat's hand, laid out in its medal's own box and drawn from the medal's centre, before its
 * figure and turning about its grip. While it is dealt every back lands where the whole hand will hold it, so a landing draws that back alone and moves no other.
 */
export function HeldHand({ count, side, scale, ...state }: HandState & { count: number; side: OpponentSide; scale: number }) {
  const cards = state.dealing ? state.held : count;
  const fan = useMemo(() => heldFan(side, cards, scale), [side, cards, scale]);
  const { grip, shadow } = fan;
  const u = keyScale(scale);
  const backs = useMemo(() => fan.backs.slice(0, count), [fan, count]);
  const { left, closed, keys } = useClosingUp(fan, state.dealing);
  const backId = useCardBackId();
  const table = useCardTable();
  const ring = table?.seats[side];
  const { lift, low } = useHandBeats(state);
  // Drawn and thrown from by one pose, so no card in flight parts from the hand. Left in place on unmount: the play that empties a hand unmounts it before the throw reads where it stood.
  const poses = table?.poses;
  useEffect(() => void poses?.set(side, () => ({ lift: lift.get(), low: low.get() })), [poses, side, lift, low]);
  useCardGroupRects(table, `fan:${side}:`, [lift, low, closed], () => {
    "worklet";
    if (!ring) return [];
    const now = closed.value;
    const standing = left && now < 1 ? backs.map(({ corners }, i) => ({ corners: corners.map((c, k) => between(left[i].corners[k], c, now) as [number, number]) })) : backs;
    return fanBacks({ x: ring.x + grip.x, y: ring.y + grip.y }, standing, handShift({ lift: lift.value, low: low.value }, u), true);
  });
  const nearer = useDerivedValue(() => handShift({ lift: lift.value, low: low.value }, u).s);
  const reach = useMemo(() => {
    const of = (pose: typeof REST) => Math.max(...fan.backs.map(({ corners }) => reachOf(corners, corners.map((c) => shifted(c, handShift(pose, u))))));
    return { lift: of({ lift: 1, low: 0 }), low: of({ lift: 0, low: 1 }) };
  }, [fan, u]);
  const posed = useAnimatedStyle(() => {
    const { s, dy } = handShift({ lift: inPixels(lift.value, reach.lift), low: inPixels(low.value, reach.low) }, u);
    return { transform: EACH_NEARER ? [{ translateY: dy }] : [{ translateY: dy }, ...evenly(s)] };
  });
  // As much larger as the backs it is cast by, and about the grip as they are.
  const cast = useAnimatedStyle(() => ({ transform: EACH_NEARER ? [...evenly(nearer.get())] : [] }));
  const middle = seatDisc(scale, side) / 2;
  return (
    <Animated.View
      testID="seat-hand"
      pointerEvents="none"
      style={[styles.grip, { left: middle + grip.x, top: middle + grip.y }, posed]}
      {...a11yHidden()}
    >
      {shadow && <Animated.View testID="seat-hand-shadow" style={[styles.shadow, boxStyle(shadow), { transformOrigin: [-shadow.x, -shadow.y, 0] }, cast]} />}
      {backs.map((back, i) => (
        <SeatBack key={keys[i]} id={`fan:${side}:${i}`} back={back} left={left?.[i]} closed={closed} nearer={EACH_NEARER ? nearer : undefined} backId={backId} zIndex={i} down={state.passed} />
      ))}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  // A browser's layer of its own, always: thirteen turned backs, or what lands beside them draws them anew at every frame. Asked for by `opacity`: `transform` lets a browser stretch the picture as the hand stands nearer, in place of drawing it again.
  grip: { position: "absolute", width: 0, height: 0, zIndex: Layer.seatHand, ...(Platform.OS === "web" && ({ willChange: "opacity" } as ViewStyle)) },
  /** What a hand held over the cloth casts on it. */
  shadow: { position: "absolute", backgroundImage: "radial-gradient(closest-side, rgba(0,0,0,.42) 25%, transparent)" } as ViewStyle,
});
