import React, { useEffect, useRef, useState, type ReactNode } from "react";
import { StyleSheet, Text, View, type StyleProp, type TextStyle } from "react-native";
import { nameSet } from "@/components/nameFit";
import { Picture } from "@/components/parts/Picture";
import Animated, { ReduceMotion, useAnimatedReaction, useAnimatedStyle, withDelay, withSequence, withSpring, withTiming, type SharedValue } from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { Eyes, type Mood } from "@/components/parts/Eyes";
import { Frame, FRAME_TALL, FRAME_WINDOW, framePictures } from "@/components/parts/Frame";
import { FRAME_PERSPECTIVE } from "@/components/parts/frameModel";
import { UNDER_FRAME } from "@/components/parts/underFrame";
import { bearingAt, feelingFor, type Feeling } from "@/components/parts/feelingModel";
import { figureOf, type Figure, type Hat } from "@/components/parts/figureModel";
import { useChosenFigures } from "@/lib/chosenFigures";
import { a11yHidden } from "@/lib/a11y";
import { usePrefersReducedMotion } from "@/lib/accessibility";
import { useFontScale } from "@/lib/device/orientation";
import { useOwnedValue } from "@/lib/motion";
import type { BotDifficulty } from "@/lib/game/gameEngine";
import { webDeps } from "@/lib/platform";
import { onePlane } from "@/lib/onePlane";
import { Enamel, Font, Motion, TEXT_FIT_MIN_SCALE } from "@/lib/theme";
import { drawnFrom, inTwo } from "@/lib/sharp";
import { absoluteBox } from "@/components/boxStyle";
import { evenly } from "@/lib/evenly";

const PICTURES: Record<Figure["who"], Record<Hat, () => number>> = {
  bot: {
    crown: inTwo(312, () => require("../../assets/images/room/bot_crown.webp") as number, () => require("../../assets/images/room/large/bot_crown.webp") as number),
    horns: inTwo(312, () => require("../../assets/images/room/bot_horns.webp") as number, () => require("../../assets/images/room/large/bot_horns.webp") as number),
    nightcap: inTwo(312, () => require("../../assets/images/room/bot_nightcap.webp") as number, () => require("../../assets/images/room/large/bot_nightcap.webp") as number),
    cone: inTwo(312, () => require("../../assets/images/room/bot_cone.webp") as number, () => require("../../assets/images/room/large/bot_cone.webp") as number),
    topper: inTwo(312, () => require("../../assets/images/room/bot_topper.webp") as number, () => require("../../assets/images/room/large/bot_topper.webp") as number),
  },
  person: {
    crown: inTwo(312, () => require("../../assets/images/room/person_crown.webp") as number, () => require("../../assets/images/room/large/person_crown.webp") as number),
    horns: inTwo(312, () => require("../../assets/images/room/person_horns.webp") as number, () => require("../../assets/images/room/large/person_horns.webp") as number),
    nightcap: inTwo(312, () => require("../../assets/images/room/person_nightcap.webp") as number, () => require("../../assets/images/room/large/person_nightcap.webp") as number),
    cone: inTwo(312, () => require("../../assets/images/room/person_cone.webp") as number, () => require("../../assets/images/room/large/person_cone.webp") as number),
    topper: inTwo(312, () => require("../../assets/images/room/person_topper.webp") as number, () => require("../../assets/images/room/large/person_topper.webp") as number),
  },
};

/** What every figure there is is drawn from in a frame `w` wide, that frame with it, to fetch before one is shown. */
export const portraitPictures = (w: number, density: number): number[] => [...framePictures(w, density), ...Object.values(PICTURES).flatMap((hats) => Object.values(hats).flatMap((picture) => drawnFrom(picture(), PLATE.w * w, density)))];

/** The picture's place on the card it was drawn for, in card widths, and each hat's eyes in it. */
const PLATE = { x: -0.1, y: -0.11, w: 1.2, h: 1.62 };
const EYES: Record<Hat, { x: number; y: number }> = { crown: { x: 0.425, y: 0.88 }, horns: { x: 0.588, y: 0.875 }, nightcap: { x: 0.452, y: 0.875 }, cone: { x: 0.425, y: 0.88 }, topper: { x: 0.588, y: 0.875 } };
/** How the figure stands in its own portrait: a little smaller than the card it was drawn for, and up out of the frame. */
export const FIGURE_AT = { scale: 0.86, y: -0.04 };

/** Where the collar begins, how much of the picture the head keeps under that, and the point it turns about, in card widths. */
const NECK = { at: 1.172, under: 0.002, turns: 1.2 };

/** A visor shows no mouth: its head says the more. */
const VISOR_TILTS = 1.25;

/** `feeling` takes them `from` ms on `clock`, which runs whatever they stand in. */
export interface Takes { feeling: Feeling; clock: SharedValue<number>; from: number }

/** The figure as its head turns on its collar: one picture laid twice and cut at the neck. */
function Taking({ feeling, clock, from, picture, w, tilts, eyes }: Takes & { picture: number; /** How far the head goes of what its feeling asks. */ tilts: number; w: number; eyes: (mood: Mood) => ReactNode }) {
  const still = usePrefersReducedMotion();
  const [felt, setFelt] = useState(still);
  useAnimatedReaction(
    () => clock.value >= (still ? 0 : from),
    (now, was) => {
      if (now !== was) scheduleOnRN(setFelt, now);
    },
    webDeps([clock, from, still])
  );
  const settled = feelingFor(feeling);
  const ms = (e: number) => {
    "worklet";
    return still ? (e >= 0 ? settled : 0) : e - from;
  };
  const headed = useAnimatedStyle(() => {
    const { rot, head, body } = bearingAt(feeling, ms(clock.value));
    return { transform: [{ translateY: (body + head * tilts) * w }, { rotate: `${rot * tilts}deg` }] };
  });
  const collared = useAnimatedStyle(() => ({ transform: [{ translateY: bearingAt(feeling, ms(clock.value)).body * w }] }));
  const reach = w * REACH;
  const across = { left: -reach, right: -reach };
  const laid = { ...absoluteBox(PLATE, w), left: PLATE.x * w + reach };
  return (
    <>
      <Animated.View style={[StyleSheet.absoluteFill, { transformOrigin: [w / 2, NECK.turns * w, 0] }, headed]}>
        <View style={[styles.window, across, { top: -reach, height: (NECK.at + NECK.under) * w + reach }]}>
          <Picture source={picture} style={[laid, { top: PLATE.y * w + reach }]} />
        </View>
        {eyes(felt ? (feeling === "champion" ? "proud" : feeling) : "calm")}
      </Animated.View>
      <Animated.View style={[styles.window, across, { top: NECK.at * w, height: (PLATE.h + PLATE.y - NECK.at) * w }, collared]}>
        <Picture source={picture} style={[laid, { top: (PLATE.y - NECK.at) * w }]} />
      </Animated.View>
    </>
  );
}

/** How far eyes go to look at something beside them, in card widths. */
const GLANCE = 0.03;

/**
 * One player, framed: the same figure as on every other screen, alive enough to answer. A seat that
 * changes hands turns its portrait over; `attention` counts up each time there is something beside it to look at.
 */
export function Portrait({
  name,
  look,
  w,
  difficulty,
  mood,
  takes,
  attention = 0,
  figureStyle,
  frameStyle,
  double,
  stand,
}: {
  name: string;
  /** Who they are at a table with others, where `figuresAt` spreads the hats. */
  look?: Figure;
  /** The frame's width; its height is `FRAME_TALL` times that. */
  w: number;
  /** A bot's, which is how it looks at you. */
  difficulty?: BotDifficulty;
  mood?: Mood;
  /** How they take the place they came in, from when on. Its own face and figure then, over `mood`. */
  takes?: Takes;
  attention?: number;
  /** While the portrait is on its way to its place: how its figure and its frame differ from how they rest. */
  figureStyle?: object;
  frameStyle?: object;
  /** What stood in the figure's place on another screen, in the same card's measures: laid over the figure, it goes without either ever being seen through. */
  double?: { picture: ReactNode };
  /** What it stands in instead of a frame of its own, by its medal: that stays, and only the figure turns. */
  stand?: (medal: Figure["medal"]) => ReactNode;
}) {
  const reduceMotion = usePrefersReducedMotion();
  const chosen = useChosenFigures();
  const figure = look ?? figureOf(name, chosen);
  const [shown, setShown] = useState({ name, difficulty, figure });
  const turn = useOwnedValue(0);
  const blink = useOwnedValue(0);
  const glance = useOwnedValue(0);
  const changed = shown.name !== name || shown.difficulty !== difficulty || shown.figure.who !== figure.who || shown.figure.hat !== figure.hat || shown.figure.medal !== figure.medal;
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

  const looking = useAnimatedStyle(() => ({ transform: [{ translateX: glance.get() * GLANCE * w }, { scaleY: 1 - blink.get() * 0.92 }] }));
  const turned = useAnimatedStyle(() => ({ transform: onePlane([{ perspective: w * FRAME_PERSPECTIVE }, { rotateY: `${turn.get()}deg` }]) }));
  const { hat, who, medal } = shown.figure;
  const foot = w * (FRAME_TALL - FRAME_WINDOW.inset);
  const reach = w * REACH;
  const eyes = (shows: Mood | undefined) => (
    <Animated.View style={[styles.eyes, { left: EYES[hat].x * w, top: EYES[hat].y * w }, looking]}>
      <Eyes x={0} y={0} w={w} who={who} gaze={who === "person" ? "person" : (shown.difficulty ?? "medium")} mood={shows} />
    </Animated.View>
  );
  return (
    // A hat reaches over whatever stands above the frame, a key of its own included.
    <Animated.View testID="portrait" pointerEvents="none" style={[{ width: w, height: w * FRAME_TALL }, !stand && turned]} {...a11yHidden()}>
      <Animated.View style={[StyleSheet.absoluteFill, frameStyle]}>
        {stand ? stand(medal) : <Frame w={w} lit={medal} />}
      </Animated.View>
      {/* The window cuts the figure at its foot and nowhere else: a hat may stand out of the frame. */}
      <Animated.View style={[styles.window, { left: -reach, right: -reach, top: -reach, height: foot + reach }, stand && turned]}>
        <Animated.View style={[{ position: "absolute", left: reach, top: reach, width: w, height: w * FRAME_TALL }, { transform: [{ translateY: FIGURE_AT.y * w }, ...evenly(FIGURE_AT.scale)] }, figureStyle]}>
          {takes ? (
            <Taking {...takes} picture={PICTURES[who][hat]()} w={w} tilts={who === "bot" ? VISOR_TILTS : 1} eyes={eyes} />
          ) : (
            <>
              <Picture source={PICTURES[who][hat]()} style={absoluteBox(PLATE, w)} />
              {eyes(mood)}
            </>
          )}
          {double?.picture}
        </Animated.View>
      </Animated.View>
    </Animated.View>
  );
}

/** The name of whoever is framed: one line, bare, no wider than `room`, and of the size every one of `among` has room at. `k` is how much larger than on a phone it is read. */
export function PortraitName({ name, room, k = 1, size = UNDER_FRAME.name, among = [name], style }: { name: string; among?: readonly string[]; room: number; k?: number; size?: number; style?: StyleProp<TextStyle> }) {
  const text = useFontScale();
  return (
    <Text numberOfLines={1} style={[styles.name, { maxWidth: room, fontSize: Math.min(...among.map((one) => nameSet(one, room / k, size, text))) * k, lineHeight: size * UNDER_FRAME.leading * k }, style]} adjustsFontSizeToFit minimumFontScale={TEXT_FIT_MIN_SCALE}>
      {name}
    </Text>
  );
}

const REACH = 0.3;

const styles = StyleSheet.create({
  window: { position: "absolute", overflow: "hidden" },
  name: { textAlign: "center", fontFamily: Font.title, color: Enamel.slab.ink },
  eyes: { position: "absolute", width: 0, height: 0 },
});
