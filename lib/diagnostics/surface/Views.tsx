import { useEffect } from "react";
import { StyleSheet, View } from "react-native";
import Animated, { Easing, useAnimatedStyle, withTiming, type SharedValue } from "react-native-reanimated";
import { evenly } from "@/lib/evenly";
import { ownLayer, useOwnedValue } from "@/lib/motion";
import { BACK, CARD, CARDS, FACES, isFace, movesIn, PROOF_MS, proofPose, proofShade, SHADES, type ProofProps, type ProofScene } from "./model";

type Part = { i: number; scene: ProofScene; clock: SharedValue<number>; w: number; h: number };

function Card({ i, scene, clock, w, h }: Part) {
  const moves = movesIn(scene, i);
  const style = useAnimatedStyle(() => {
    const p = proofPose(scene, i, moves ? clock.value : 0, w, h);
    return { transform: [{ translateX: p.x - CARD.w / 2 }, { translateY: p.y - CARD.h / 2 }, { rotate: `${p.turn}rad` }, ...evenly(p.scale)], ...ownLayer(moves && clock.value < PROOF_MS[scene]) };
  });
  return <Animated.Image source={isFace(i) ? FACES[i] : BACK} fadeDuration={0} resizeMode="stretch" style={[styles.card, style]} />;
}

function Shade({ i, scene, clock }: Part) {
  const style = useAnimatedStyle(() => ({ opacity: proofShade(scene, i, clock.value) }));
  return <Animated.View style={[StyleSheet.absoluteFill, styles.shade, style]} />;
}

export function ProofViews({ scene, w, h }: ProofProps) {
  const clock = useOwnedValue(0);
  useEffect(() => {
    clock.set(withTiming(PROOF_MS[scene], { duration: PROOF_MS[scene], easing: Easing.linear }));
  }, [clock, scene]);
  const part = { scene, clock, w, h };
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none">
      {Array.from({ length: SHADES }, (_, i) => <Shade key={`shade-${i}`} i={i} {...part} />)}
      {Array.from({ length: CARDS }, (_, k) => CARDS - 1 - k).map((i) => <Card key={i} i={i} {...part} />)}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { position: "absolute", left: 0, top: 0, width: CARD.w, height: CARD.h },
  shade: { backgroundColor: "black" },
});
