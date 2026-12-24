import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { StyleSheet, View, type ViewStyle } from "react-native";
import Animated, { Easing, ReduceMotion, useAnimatedStyle, withSequence, withTiming } from "react-native-reanimated";
import { between, handStretch, heldFan, REST, stoodIn, type HeldFan } from "@/components/fanGeometry";
import { seatDisc, type OpponentSide } from "@/components/seatLayout";
import { a11yHidden } from "@/lib/a11y";
import { usePrefersReducedMotion } from "@/lib/accessibility";
import { useCardBackId } from "@/lib/cosmetics";
import { useOwnedValue } from "@/lib/motion";
import { Layer, motionMs } from "@/lib/theme";
import { fanBacks } from "./cardRects";
import { beatFor, type HandState } from "./handBeats";
import { SeatBack } from "./seatBack";
import { useCardGroupRects, useCardTable } from "./useCardRects";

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
    const out = { duration: motionMs(beat.out, reduceMotion), easing: Easing.out(Easing.cubic), reduceMotion: ReduceMotion.Never };
    const back = { duration: motionMs(beat.back, reduceMotion), easing: Easing.inOut(Easing.cubic), reduceMotion: ReduceMotion.Never };
    lift.set(withSequence(withTiming(beat.lift, out), withTiming(REST.lift, back)));
    open.set(withSequence(withTiming(beat.open, out), withTiming(REST.open, back)));
  }, [held, dealing, onTurn, passed, reduceMotion, lift, open]);
  return { lift, open };
}

/** Where each back still held stood before cards last left the hand, and how far they have closed up since. */
function useClosingUp(fan: HeldFan, dealing: boolean) {
  const [shown, setShown] = useState(fan);
  const [left, setLeft] = useState<ReturnType<typeof stoodIn> | null>(null);
  const reduceMotion = usePrefersReducedMotion();
  const closed = useOwnedValue(1);
  if (fan !== shown) {
    setShown(fan);
    setLeft(!dealing && !reduceMotion && fan.scale === shown.scale && fan.backs.length < shown.backs.length ? stoodIn(shown, fan) : null);
  }
  // Before the paint, which would otherwise show the hand closed for a frame.
  useLayoutEffect(() => {
    if (!left) return;
    closed.set(0);
    closed.set(withTiming(1, { duration: motionMs("shift", reduceMotion), easing: Easing.out(Easing.cubic), reduceMotion: ReduceMotion.Never }));
  }, [left, reduceMotion, closed]);
  return { left, closed };
}

/**
 * The first `count` backs of a seat's hand, laid out in its medal's own box and drawn from the medal's centre, held at its
 * grip. While it is dealt every back lands where the whole hand will hold it, so a landing draws that back alone and moves no other.
 */
export function HeldHand({ count, side, scale, ...state }: HandState & { count: number; side: OpponentSide; scale: number }) {
  const cards = state.dealing ? state.held : count;
  const fan = useMemo(() => heldFan(side, cards, scale), [side, cards, scale]);
  const { grip, shadow } = fan;
  const backs = useMemo(() => fan.backs.slice(0, count), [fan, count]);
  const { left, closed } = useClosingUp(fan, state.dealing);
  const backId = useCardBackId();
  const table = useCardTable();
  const ring = table?.seats[side];
  const { lift, open } = useHandBeats(state);
  // Drawn and thrown from by one pose, so no card in flight parts from the hand. Left in place on unmount: the play that empties a hand unmounts it before the throw reads where it stood.
  const poses = table?.poses;
  useEffect(() => void poses?.set(side, () => ({ lift: lift.get(), open: open.get() })), [poses, side, lift, open]);
  useCardGroupRects(table, `fan:${side}:`, [lift, open, closed], () => {
    "worklet";
    if (!ring) return [];
    const now = closed.value;
    const standing = left && now < 1 ? backs.map(({ corners }, i) => ({ corners: corners.map((c, k) => between(left[i].corners[k], c, now) as [number, number]) })) : backs;
    return fanBacks({ x: ring.x + grip.x, y: ring.y + grip.y }, standing, handStretch(side, { lift: lift.value, open: open.value }));
  });
  const posed = useAnimatedStyle(() => {
    const { sx, sy } = handStretch(side, { lift: lift.value, open: open.value });
    return { transform: [{ scaleX: sx }, { scaleY: sy }] };
  });
  const middle = seatDisc(scale, side) / 2;
  return (
    <Animated.View
      testID="seat-hand"
      pointerEvents="none"
      style={[styles.grip, { left: middle + grip.x, top: middle + grip.y }, posed]}
      {...a11yHidden()}
    >
      <View testID="seat-hand-shadow" style={[styles.shadow, { left: shadow.x, top: shadow.y, width: shadow.w, height: shadow.h }]} />
      {backs.map((back, i) => (
        <SeatBack key={i} id={`fan:${side}:${i}`} back={back} left={left?.[i]} closed={closed} backId={backId} zIndex={i} />
      ))}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  grip: { position: "absolute", width: 0, height: 0, zIndex: Layer.seatHand },
  /** What the whole hand casts on the cloth it is held over. */
  shadow: { position: "absolute", backgroundImage: "radial-gradient(closest-side, rgba(0,0,0,.5) 45%, transparent)" } as ViewStyle,
});
