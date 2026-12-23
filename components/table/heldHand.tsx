import { useEffect, useMemo, useRef } from "react";
import { StyleSheet, View, type ViewStyle } from "react-native";
import Animated, { Easing, ReduceMotion, useAnimatedStyle, withSequence, withTiming } from "react-native-reanimated";
import { handStretch, heldFan, REST } from "@/components/fanGeometry";
import { drawnDisc, type OpponentSide } from "@/components/seatLayout";
import { a11yHidden } from "@/lib/a11y";
import { usePrefersReducedMotion } from "@/lib/accessibility";
import { useCardBackId } from "@/lib/cosmetics";
import { useOwnedValue } from "@/lib/motion";
import { Layer, motionMs } from "@/lib/theme";
import { fanBacks } from "./cardRects";
import { beatFor, type HandState } from "./handBeats";
import { useLevelShade } from "./LampGloss";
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

/**
 * The first `count` backs of a seat's hand, laid out in its ring's own box and drawn from the ring's centre, pinched at its
 * grip. While it is dealt every back lands where the whole hand will hold it, so a landing draws that back and the one it
 * covers, and moves no other.
 */
export function HeldHand({ count, side, scale, ...state }: HandState & { count: number; side: OpponentSide; scale: number }) {
  const cards = state.dealing ? state.held : count;
  const fan = useMemo(() => heldFan(side, cards, scale), [side, cards, scale]);
  const { grip, contact, mirrored } = fan;
  const backs = useMemo(() => fan.backs.slice(0, count), [fan, count]);
  const backId = useCardBackId();
  const table = useCardTable();
  const dim = useLevelShade(table?.shadeLevel);
  const ring = table?.seats[side];
  const { lift, open } = useHandBeats(state);
  // Drawn, published to the felt and thrown from by one pose, so no shadow or card in flight parts from the hand. Left in place
  // on unmount: the play that empties a hand unmounts it before the throw reads where it stood.
  const poses = table?.poses;
  useEffect(() => void poses?.set(side, () => ({ lift: lift.get(), open: open.get() })), [poses, side, lift, open]);
  useCardGroupRects(table, `fan:${side}:`, [lift, open], () => {
    "worklet";
    if (!ring || !contact) return [];
    // Mid-beat it touches the felt nowhere: its contact is a hair wide, and following the cards would redraw the felt every frame.
    const aloft = lift.value !== REST.lift || open.value !== REST.open;
    return fanBacks({ x: ring.x + grip.x, y: ring.y + grip.y }, backs, handStretch(side, { lift: lift.value, open: open.value }), aloft);
  });
  const posed = useAnimatedStyle(() => {
    const { sx, sy } = handStretch(side, { lift: lift.value, open: open.value });
    return { transform: [{ scaleX: sx }, { scaleY: sy }] };
  });
  return (
    <Animated.View
      testID="seat-hand"
      pointerEvents="none"
      style={[styles.grip, { left: drawnDisc(scale) / 2 + grip.x, top: drawnDisc(scale) / 2 + grip.y }, posed]}
      {...a11yHidden()}
    >
      {contact && <View testID="seat-fan-contact" style={[styles.contact, { left: -contact.w / 2, top: -contact.h / 2, width: contact.w, height: contact.h }]} />}
      {backs.map((back, i) => (
        <SeatBack key={i} id={`fan:${side}:${i}`} back={back} front={i === count - 1} mirrored={mirrored} backId={backId} dim={dim} zIndex={i} />
      ))}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  grip: { position: "absolute", width: 0, height: 0, zIndex: Layer.seatHand },
  /** The shadow under the pinch. */
  contact: { position: "absolute", backgroundImage: "radial-gradient(closest-side, rgba(0,0,0,.5), transparent)" } as ViewStyle,
});
