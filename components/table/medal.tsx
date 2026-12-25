import { useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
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
import { usePrefersReducedMotion } from "@/lib/accessibility";
import { Colors, Font, makeShadow, Motion, TableLook, withAlpha } from "@/lib/theme";
import { Picture } from "@/components/parts/Picture";
import { TableText } from "./TableText";
import { medalEntrance, medalPulse, medalSheen, roundMedalBeat } from "@/lib/timeline/roundEnding";
import { evenly } from "@/lib/evenly";

/** The seat medal's diameter at scale 1. */
export const SEAT_MEDAL = 27;
/** Shares of the diameter: the drop shadow and the sheen's band. */
const SHADOW_Y = 0.09;
const SHADOW_BLUR = 0.2;
const BAND = 0.36;
const PLACE = 0.55;
const SHEEN_TILT = "22deg";
const SHEEN = [withAlpha(Colors.white, 0), withAlpha(Colors.white, 0.85), withAlpha(Colors.white, 0)] as const;

/** The podium's medals, and the dark one of a table's last place, whose place is cut into each. */
const PODIUM = [
  () => require("../../assets/images/medals/gold.webp") as number,
  () => require("../../assets/images/medals/silver.webp") as number,
  () => require("../../assets/images/medals/bronze.webp") as number,
];
const LAST: Record<number, () => number> = {
  2: () => require("../../assets/images/medals/last2.webp") as number,
  3: () => require("../../assets/images/medals/last3.webp") as number,
  4: () => require("../../assets/images/medals/last4.webp") as number,
};

/** What the medal of `place` at a table of `seats` is drawn from. */
export function medalPicture(place: number, seats: number): number {
  return (place < seats ? PODIUM[place - 1] : (LAST[seats] ?? LAST[4]))();
}

/** Every medal a table of `seats` gives, to fetch before one is shown. */
export const medalPictures = (seats: number): number[] => Array.from({ length: seats }, (_, i) => medalPicture(i + 1, seats));

/** The medal of `place` at a table of `seats`; the place alone where its picture cannot be had. */
export function MedalFace({ place, seats, size, testID }: { place: number; seats: number; size: number; testID: string }) {
  const plain = (
    <View testID={`${testID}-plain`} style={[styles.plain, { width: size, height: size, borderRadius: size / 2 }]}>
      <TableText style={[styles.place, { fontSize: size * PLACE }]}>{`${place}`}</TableText>
    </View>
  );
  return <Picture testID={testID} source={medalPicture(place, seats)} instead={plain} resizeMode="contain" style={{ width: size, height: size }} />;
}

/** A medal struck on its place. `beat` is its one-shot shine and pulse, 0 and 1 both at rest. */
function Medal({ place, seats, size, testID, entrance, beat }: {
  place: number;
  seats: number;
  size: number;
  testID: string;
  entrance: SharedValue<number>;
  beat: SharedValue<number>;
}) {
  const pose = useAnimatedStyle(() => {
    const e = entrance.value;
    return {
      opacity: Math.min(1, e * 4),
      transform: [...evenly(medalEntrance(e) * medalPulse(beat.value))],
    };
  });
  const sheen = useAnimatedStyle(() => {
    const s = beat.value > 0 && beat.value < 1 ? beat.value : entrance.value;
    const at = medalSheen(s);
    return { display: at > 0 && at < 1 ? "flex" : "none", transform: [{ translateX: (at * 2 - 1) * size }, { rotate: SHEEN_TILT }] };
  });
  const band = size * BAND;
  const round = { width: size, height: size, borderRadius: size / 2 };
  return (
    <Animated.View style={[round, makeShadow(Colors.shadow, 0, size * SHADOW_Y, 0.7, size * SHADOW_BLUR, 0), pose]}>
      <MedalFace testID={testID} place={place} seats={seats} size={size} />
      <Animated.View pointerEvents="none" style={[styles.face, round]}>
        <Animated.View style={[styles.sheen, { width: band, height: size * 2, left: (size - band) / 2, top: -size / 2 }, sheen]}>
          <LinearGradient start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} colors={SHEEN} style={StyleSheet.absoluteFill} />
        </Animated.View>
      </Animated.View>
    </Animated.View>
  );
}

/** A seat's medal: struck once as the seat goes out, then catching the light as its gain counts in at the round's end. */
export function SeatMedal({ place, seats, scale, arrives, ending }: {
  place: number;
  seats: number;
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
  return <Medal place={place} seats={seats} size={SEAT_MEDAL * scale} testID="seat-finish-trophy" entrance={entrance} beat={beat} />;
}

function useMedalBeat(ending: SharedValue<number> | undefined, order: number): SharedValue<number> {
  return useDerivedValue(() => (ending ? roundMedalBeat(ending.value, order) : 0));
}

const styles = StyleSheet.create({
  plain: { position: "absolute", backgroundColor: TableLook.medal.rim, borderWidth: 1, borderColor: TableLook.medal.edge, alignItems: "center", justifyContent: "center" },
  place: { fontFamily: Font.display, color: TableLook.ivory },
  face: { position: "absolute", left: 0, top: 0, overflow: "hidden" },
  sheen: { position: "absolute" },
});
