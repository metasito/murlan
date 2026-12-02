import { useEffect, useState } from "react";
import { StyleSheet } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import Ionicons from "@expo/vector-icons/Ionicons";
import Animated, {
  cancelAnimation,
  Easing,
  ReduceMotion,
  useAnimatedStyle,
  useDerivedValue,
  useSharedValue,
  withTiming,
  type SharedValue,
} from "react-native-reanimated";
import { a11yHidden } from "@/lib/a11y";
import { usePrefersReducedMotion } from "@/lib/accessibility";
import type { placementMetal } from "@/lib/placement";
import { Colors, makeShadow, Motion, withAlpha } from "@/lib/theme";
import { medalEntrance, medalPulse, medalSheen, roundMedalBeat, roundNoteShown } from "@/lib/timeline/roundEnding";

/** The seat medal's diameter at scale 1. */
export const SEAT_MEDAL = 27;
/** Shares of the diameter: the bezel, the trophy, the drop shadow and the sheen's band. */
const BEZEL = 0.09;
const TROPHY = 0.56;
const SHADOW_Y = 0.09;
const SHADOW_BLUR = 0.2;
const BAND = 0.36;
const SHEEN_TILT = "22deg";
const DIAGONAL = { start: { x: 0.15, y: 0 }, end: { x: 0.85, y: 1 } };
const SHEEN = [withAlpha(Colors.white, 0), withAlpha(Colors.white, 0.85), withAlpha(Colors.white, 0)] as const;

export type Metal = NonNullable<ReturnType<typeof placementMetal>>;

/** A podium place struck in its metal. `beat` is its one-shot shine and pulse, 0 and 1 both at rest. */
function Medal({ metal, size, testID, entrance, beat }: {
  metal: Metal;
  size: number;
  testID: string;
  entrance: SharedValue<number>;
  beat: SharedValue<number>;
}) {
  const pose = useAnimatedStyle(() => {
    const e = entrance.value;
    return {
      opacity: Math.min(1, e * 4),
      transform: [{ scale: medalEntrance(e) * medalPulse(beat.value) }],
    };
  });
  const sheen = useAnimatedStyle(() => {
    const s = beat.value > 0 && beat.value < 1 ? beat.value : entrance.value;
    const at = medalSheen(s);
    return { display: at > 0 && at < 1 ? "flex" : "none", transform: [{ translateX: (at * 2 - 1) * size }, { rotate: SHEEN_TILT }] };
  });
  const bezel = size * BEZEL;
  const face = size - 2 * bezel;
  const band = size * BAND;
  return (
    <Animated.View style={[{ width: size, height: size, borderRadius: size / 2 }, makeShadow(Colors.shadow, 0, size * SHADOW_Y, 0.7, size * SHADOW_BLUR, 0), pose]}>
      <LinearGradient {...DIAGONAL} colors={[metal.light, metal.edge]} style={[styles.centre, { width: size, height: size, borderRadius: size / 2 }]}>
        <LinearGradient
          {...DIAGONAL}
          colors={[metal.mid, metal.light, metal.mid, metal.deep]}
          locations={[0, 0.3, 0.6, 1]}
          style={[styles.centre, styles.face, { width: face, height: face, borderRadius: face / 2 }]}
        >
          <Ionicons testID={testID} name="trophy" size={size * TROPHY} color={metal.ink} {...a11yHidden()} />
          <Animated.View pointerEvents="none" style={[styles.sheen, { width: band, height: size * 2, left: (face - band) / 2, top: (face - size * 2) / 2 }, sheen]}>
            <LinearGradient start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} colors={SHEEN} style={StyleSheet.absoluteFill} />
          </Animated.View>
        </LinearGradient>
      </LinearGradient>
    </Animated.View>
  );
}

/** A seat's medal: struck once as the seat goes out, then catching the light as its gain counts in at the round's end. */
export function SeatMedal({ place, metal, scale, arrives, ending }: {
  place: number;
  metal: Metal;
  scale: number;
  /** False for a seat that was already out when it was first drawn: a resumed round shows its medals, not their arrival. */
  arrives: boolean;
  ending?: SharedValue<number>;
}) {
  const reduce = usePrefersReducedMotion();
  const [struck] = useState(arrives && !reduce);
  const entrance = useSharedValue(struck ? 0 : 1);
  useEffect(() => {
    if (!struck) return;
    entrance.set(withTiming(1, { duration: Motion.duration.reveal, easing: Easing.linear, reduceMotion: ReduceMotion.Never }));
    return () => cancelAnimation(entrance);
  }, [struck, entrance]);
  const beat = useMedalBeat(ending, place - 1);
  return <Medal metal={metal} size={SEAT_MEDAL * scale} testID="seat-finish-trophy" entrance={entrance} beat={beat} />;
}

/** The viewer's own medal in the round's result, struck on the ending's clock. */
export function ResultMedal({ metal, size, order, ending }: { metal: Metal; size: number; order: number; ending: SharedValue<number> }) {
  const entrance = useDerivedValue(() => roundNoteShown(ending.value));
  const beat = useMedalBeat(ending, order);
  return <Medal metal={metal} size={size} testID="round-result-trophy" entrance={entrance} beat={beat} />;
}

function useMedalBeat(ending: SharedValue<number> | undefined, order: number): SharedValue<number> {
  return useDerivedValue(() => (ending ? roundMedalBeat(ending.value, order) : 0));
}

const styles = StyleSheet.create({
  centre: { alignItems: "center", justifyContent: "center" },
  face: { overflow: "hidden" },
  sheen: { position: "absolute" },
});
