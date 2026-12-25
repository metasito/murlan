import React from "react";
import { StyleSheet } from "react-native";
import Animated, { FadeIn, useAnimatedStyle } from "react-native-reanimated";
import type { Box } from "@/components/homeCardField";
import { atHome, type Flight } from "@/components/parts/camera";
import { GoldButton, GoldText } from "@/components/parts/GoldButton";
import type { ActionWas } from "@/components/rooms/RoomStage";
import { boxStyle } from "@/components/boxStyle";
import { usePrefersReducedMotion } from "@/lib/accessibility";
import { Motion } from "@/lib/theme";

const WORD = 22;
/** A sentence in the button is set smaller than its one word, over two lines where it needs them. */
const SENTENCE = 17;
const SENTENCE_LINES = 2;

/** Home's button as it is set: `sentence` where it says more than the one word for play. */
export const actionSet = (text: string, sentence: boolean, k: number): ActionWas => ({ text, size: (sentence ? SENTENCE : WORD) * k, lines: sentence ? SENTENCE_LINES : 1 });

/** Home's one button: the thing the card in front does. It goes into the room with the camera, which draws it from then on. */
export function HomeActionButton({
  set,
  label,
  box,
  k,
  flight,
  onPress,
}: {
  set: ActionWas;
  /** What it is called in full: the button's own text is part of it. */
  label: string;
  box: Box;
  k: number;
  flight: Flight;
  onPress: () => void;
}) {
  const reduceMotion = usePrefersReducedMotion();
  const here = useAnimatedStyle(() => ({ opacity: atHome(flight) }));
  return (
    <Animated.View style={[styles.box, boxStyle(box), here]}>
      <GoldButton testID="home-hero" {...set} k={k} label={label} onPress={onPress} style={styles.fill}>
        <Animated.View key={set.text} entering={reduceMotion ? undefined : FadeIn.duration(Motion.duration.notice)}>
          <GoldText {...set} />
        </Animated.View>
      </GoldButton>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  box: { position: "absolute" },
  fill: { flex: 1 },
});
