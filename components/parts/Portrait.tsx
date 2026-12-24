import React, { useEffect, useRef, useState, type ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import { Picture } from "@/components/parts/Picture";
import Animated, { ReduceMotion, useAnimatedStyle, withDelay, withSequence, withSpring, withTiming, type SharedValue } from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { Frame, FRAME_TALL, FRAME_WINDOW } from "@/components/parts/Frame";
import { figureOf, type Figure, type Hat } from "@/components/parts/figureModel";
import { a11yHidden } from "@/lib/a11y";
import { usePrefersReducedMotion } from "@/lib/accessibility";
import { useOwnedValue } from "@/lib/motion";
import type { BotDifficulty } from "@/lib/game/gameEngine";
import { Enamel, Motion } from "@/lib/theme";

const PICTURES: Record<Figure["who"], Record<Hat, () => number>> = {
  bot: {
    crown: () => require("../../assets/images/room/bot_crown.webp") as number,
    horns: () => require("../../assets/images/room/bot_horns.webp") as number,
    nightcap: () => require("../../assets/images/room/bot_nightcap.webp") as number,
  },
  person: {
    crown: () => require("../../assets/images/room/person_crown.webp") as number,
    horns: () => require("../../assets/images/room/person_horns.webp") as number,
    nightcap: () => require("../../assets/images/room/person_nightcap.webp") as number,
  },
};

/** Every figure there is, to fetch before one is shown. */
export const portraitPictures = (): number[] => Object.values(PICTURES).flatMap((hats) => Object.values(hats).map((picture) => picture()));

/** The picture's place on the card it was drawn for, in card widths, and each hat's eyes in it. */
const PLATE = { x: -0.1, y: -0.11, w: 1.2, h: 1.62 };
const EYES: Record<Hat, { x: number; y: number }> = { crown: { x: 0.425, y: 0.88 }, horns: { x: 0.588, y: 0.875 }, nightcap: { x: 0.452, y: 0.875 } };
/** How the figure stands in its own portrait: a little smaller than the card it was drawn for, and up out of the frame. */
export const FIGURE_AT = { scale: 0.86, y: -0.04 };

/** An eye in card widths. The better a bot plays, the narrower it looks at you. */
const LOOKS: Record<"person" | BotDifficulty, { w: number; h: number; apart: number; turn: number }> = {
  person: { w: 0.046, h: 0.074, apart: 0.082, turn: 0 },
  easy: { w: 0.074, h: 0.074, apart: 0.088, turn: 0 },
  medium: { w: 0.054, h: 0.112, apart: 0.088, turn: 0 },
  hard: { w: 0.104, h: 0.044, apart: 0.09, turn: 20 },
};

const PERSPECTIVE = 7;
/** How far eyes go to look at something beside them, in card widths. */
const GLANCE = 0.03;

function Eyes({ w, hat, look, who, blink, glance }: { w: number; hat: Hat; look: keyof typeof LOOKS; who: Figure["who"]; blink: SharedValue<number>; glance: SharedValue<number> }) {
  const eye = LOOKS[look];
  const moving = useAnimatedStyle(() => ({ transform: [{ translateX: glance.get() * GLANCE * w }, { scaleY: 1 - blink.get() * 0.92 }] }));
  const at = EYES[hat];
  return (
    <Animated.View style={[styles.eyes, { left: at.x * w, top: at.y * w }, moving]}>
      {[-1, 1].map((side) => (
        <View
          key={side}
          style={{
            position: "absolute",
            left: (side * eye.apart - eye.w / 2) * w,
            top: (-eye.h / 2) * w,
            width: eye.w * w,
            height: eye.h * w,
            borderRadius: (Math.min(eye.w, eye.h) / 2) * w,
            backgroundColor: Enamel.eyes[who],
            transform: [{ rotate: `${-side * eye.turn}deg` }],
          }}
        />
      ))}
    </Animated.View>
  );
}

/**
 * One player, framed: the same figure as on every other screen, alive enough to answer. A seat that
 * changes hands turns its portrait over; `attention` counts up each time there is something beside it to look at.
 */
export function Portrait({
  name,
  look,
  w,
  difficulty,
  attention = 0,
  figureStyle,
  frameStyle,
  double,
}: {
  name: string;
  /** Who they are at a table with others, where `figuresAt` spreads the hats. */
  look?: Figure;
  /** The frame's width; its height is `FRAME_TALL` times that. */
  w: number;
  /** A bot's, which is how it looks at you. */
  difficulty?: BotDifficulty;
  attention?: number;
  /** While the portrait is on its way to its place: how its figure and its frame differ from how they rest. */
  figureStyle?: object;
  frameStyle?: object;
  /** What stood in the figure's place on another screen, in the same card's measures: laid over the figure, it goes without either ever being seen through. */
  double?: { picture: ReactNode };
}) {
  const reduceMotion = usePrefersReducedMotion();
  const figure = look ?? figureOf(name);
  const [shown, setShown] = useState({ name, difficulty, figure });
  const turn = useOwnedValue(0);
  const blink = useOwnedValue(0);
  const glance = useOwnedValue(0);
  const changed = shown.name !== name || shown.difficulty !== difficulty || shown.figure.hat !== figure.hat || shown.figure.medal !== figure.medal;
  if (changed && reduceMotion) setShown({ name, difficulty, figure });
  const next = useRef(() => {});
  useEffect(() => {
    next.current = () => setShown({ name, difficulty, figure });
  });

  useEffect(() => {
    if (!changed || reduceMotion) return;
    const over = () => next.current();
    turn.set(
      withTiming(90, { duration: Motion.duration.tap }, (finished) => {
        "worklet";
        if (!finished) return;
        scheduleOnRN(over);
        turn.set(-90);
        turn.set(withSpring(0, Motion.spring.dealt));
        blink.set(withDelay(Motion.duration.shift, withSequence(withTiming(1, { duration: Motion.duration.flash }), withTiming(0, { duration: Motion.duration.flash })), ReduceMotion.Never));
      })
    );
  }, [blink, changed, reduceMotion, turn]);

  const looked = useRef(attention);
  useEffect(() => {
    if (looked.current === attention) return;
    looked.current = attention;
    if (reduceMotion) return;
    glance.set(withSequence(withTiming(1, { duration: Motion.duration.tap }), withDelay(Motion.duration.reveal, withTiming(0, { duration: Motion.duration.shift }), ReduceMotion.Never)));
  }, [attention, glance, reduceMotion]);

  const turned = useAnimatedStyle(() => ({ transform: [{ perspective: w * PERSPECTIVE }, { rotateY: `${turn.get()}deg` }] }));
  const { hat, who, medal } = shown.figure;
  const foot = w * (FRAME_TALL - FRAME_WINDOW.inset);
  const reach = w * REACH;
  return (
    // A hat reaches over whatever stands above the frame, a key of its own included.
    <Animated.View testID="portrait" pointerEvents="none" style={[{ width: w, height: w * FRAME_TALL }, turned]} {...a11yHidden()}>
      <Animated.View style={[StyleSheet.absoluteFill, frameStyle]}>
        <Frame w={w} lit={medal} />
      </Animated.View>
      {/* The window cuts the figure at its foot and nowhere else: a hat may stand out of the frame. */}
      <View style={[styles.window, { left: -reach, right: -reach, top: -reach, height: foot + reach }]}>
        <Animated.View style={[{ position: "absolute", left: reach, top: reach, width: w, height: w * FRAME_TALL }, { transform: [{ translateY: FIGURE_AT.y * w }, { scale: FIGURE_AT.scale }] }, figureStyle]}>
          <Picture source={PICTURES[who][hat]()} style={{ position: "absolute", left: PLATE.x * w, top: PLATE.y * w, width: PLATE.w * w, height: PLATE.h * w }} />
          <Eyes w={w} hat={hat} who={who} look={who === "person" ? "person" : (shown.difficulty ?? "medium")} blink={blink} glance={glance} />
          {double?.picture}
        </Animated.View>
      </View>
    </Animated.View>
  );
}

const REACH = 0.3;

const styles = StyleSheet.create({
  window: { position: "absolute", overflow: "hidden" },
  eyes: { position: "absolute", width: 0, height: 0 },
});
