import React, { useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";
import { Pressable } from "@/components/parts/Pressable";
import Animated, { useAnimatedStyle, withSpring } from "react-native-reanimated";
import { CardView } from "@/components/CardView";
import { CARD_BACK_H, CARD_BACK_W } from "@/components/cardFaceModel";
import { Frame, FRAME_TALL, FRAME_WINDOW } from "@/components/parts/Frame";
import { FRAME_PERSPECTIVE } from "@/components/parts/frameModel";
import type { Figure } from "@/components/parts/figureModel";
import { Portrait } from "@/components/parts/Portrait";
import { useSink } from "@/components/parts/press";
import { a11yHidden } from "@/lib/a11y";
import { usePrefersReducedMotion } from "@/lib/accessibility";
import type { CardBackId } from "@/lib/cosmetics";
import { uiFeedback } from "@/lib/device/feedback";
import type { Card } from "@/lib/game/gameEngine";
import { useOwnedValue } from "@/lib/motion";
import { onePlane } from "@/lib/onePlane";
import { Motion, TOUCH_TARGET_MIN } from "@/lib/theme";

/** The back's share of the window it lies in. */
const LAID = 0.92;
const STAND_IN: Card = { id: "own", rank: "3", suit: "spades", isJoker: false };

/** The player's own card: their portrait on its face, the back they play with behind it. Choosing another back turns it over to show it. */
export function OwnCard({ name, look, back, w, label, backFirst = false }: { name: string; look: Figure; back: CardBackId; w: number; label: string; backFirst?: boolean }) {
  const reduceMotion = usePrefersReducedMotion();
  const { sunk, sink } = useSink(3);
  const [shown, setShown] = useState({ turned: backFirst, back });
  if (shown.back !== back) setShown({ turned: true, back });
  const { turned } = shown;
  const turn = useOwnedValue(turned ? 1 : 0);
  useEffect(() => {
    const to = turned ? 1 : 0;
    turn.set(reduceMotion ? to : withSpring(to, Motion.spring.dealt));
  }, [reduceMotion, turn, turned]);
  const face = useAnimatedStyle(() => ({ opacity: turn.get() < 0.5 ? 1 : 0, transform: onePlane([{ perspective: w * FRAME_PERSPECTIVE }, { rotateY: `${turn.get() * 180}deg` }]) }));
  const behind = useAnimatedStyle(() => ({ opacity: turn.get() < 0.5 ? 0 : 1, transform: onePlane([{ perspective: w * FRAME_PERSPECTIVE }, { rotateY: `${turn.get() * 180 - 180}deg` }]) }));
  const scale = Math.min((w * (1 - 2 * FRAME_WINDOW.inset)) / CARD_BACK_W(1), (w * (FRAME_TALL - 2 * FRAME_WINDOW.inset)) / CARD_BACK_H(1)) * LAID;
  return (
    <Pressable
      testID="own-card"
      onPressIn={sink.onPressIn}
      onPressOut={sink.onPressOut}
      onPress={() => {
        uiFeedback("light");
        setShown({ turned: !turned, back });
      }}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={[styles.card, { width: w, height: w * FRAME_TALL }]}
    >
      <Animated.View style={[StyleSheet.absoluteFill, sunk]} {...a11yHidden()}>
        <Animated.View style={[StyleSheet.absoluteFill, face]}>
          <Portrait name={name} look={look} w={w} />
        </Animated.View>
        <Animated.View style={[StyleSheet.absoluteFill, behind]}>
          <Frame w={w} lit={look.medal}>
            <View style={styles.onBack}>
              <CardView card={STAND_IN} faceDown backId={back} scale={scale} decorative />
            </View>
          </Frame>
        </Animated.View>
      </Animated.View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: { minWidth: TOUCH_TARGET_MIN, minHeight: TOUCH_TARGET_MIN },
  onBack: { ...StyleSheet.absoluteFill, alignItems: "center", justifyContent: "center" },
});
