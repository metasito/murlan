import React, { type ComponentProps, useEffect, useRef, useState } from "react";
import { StyleSheet, type StyleProp, type ViewStyle } from "react-native";
import Animated, { Easing, ReduceMotion, useAnimatedProps, useAnimatedStyle, withTiming } from "react-native-reanimated";
import Svg, { Path } from "react-native-svg";
import type { Feeling } from "@/components/parts/feelingModel";
import type { Figure } from "@/components/parts/figureModel";
import { usePrefersReducedMotion } from "@/lib/accessibility";
import type { BotDifficulty } from "@/lib/game/gameEngine";
import { useOwnedValue } from "@/lib/motion";
import { Enamel, Motion } from "@/lib/theme";

/** What a figure's eyes say. `calm` is how it looks at rest, which is its own; the others are the same on every head. */
export type Mood = "calm" | "glad" | "sour" | "cross" | "startled" | "shut" | Exclude<Feeling, "champion">;
export type Gaze = "person" | BotDifficulty;

/** Lines with round ends, in thousandths of a card's width from between the two eyes: the left one's, the right one's mirrored. */
type Look = { thick: number; line: (side: -1 | 1) => string; /** The mouth, and what else there is only one of. */ once?: string };
/** A slanted line `2 * dx` wide, its outer end `2 * dy` lower than its inner one. */
const slant = (apart: number, dx: number, dy: number, bow = 0) => (side: -1 | 1) =>
  `M${side * apart - dx} ${-side * dy}q${dx} ${side * dy + bow} ${2 * dx} ${2 * side * dy}`;

/** The better a bot plays, the narrower it looks at you. */
const CALM: Record<Gaze, Look> = {
  person: { thick: 46, line: (side) => `M${side * 82} -14v28` },
  easy: { thick: 74, line: (side) => `M${side * 88} 0h0.1` },
  medium: { thick: 54, line: (side) => `M${side * 88} -29v58` },
  hard: { thick: 44, line: slant(90, 28, -10) },
};
const MOODS: Record<Exclude<Mood, "calm">, Look> = {
  glad: { thick: 40, line: (side) => `M${side * 92 - 44} 24q44 -76 88 0` },
  sour: { thick: 40, line: slant(88, 34, 14, -10) },
  cross: { thick: 44, line: slant(90, 32, -15) },
  startled: { thick: 88, line: (side) => `M${side * 90} 0h0.1` },
  shut: { thick: 32, line: (side) => `M${side * 88 - 36} -6q36 34 72 0` },
  proud: { thick: 36, line: (side) => `M${side * 98 - 42} -24q42 -70 84 0`, once: "M-54 42h108q-14 42 -54 42t-54 -42zM-30 60h60" },
  content: { thick: 32, line: (side) => `M${side * 94 - 32} -28q32 -36 64 0`, once: "M-40 48q40 32 80 0" },
  shrug: { thick: 32, line: (side) => `M${10 + side * 90} -34v14`, once: "M66 -88q34 -18 66 0M-40 60h52q20 0 32 -14" },
  downcast: { thick: 32, line: (side) => `M${side * 62} -56L${side * 122} -36M${side * 90} -2v10`, once: "M-28 70q28 -24 56 0" },
};
/** The same feelings behind a visor, which has eyes and no mouth. */
const VISOR: Partial<typeof MOODS> = {
  proud: { thick: 46, line: (side) => `M${side * 98 - 50} 28q50 -92 100 0` },
  content: { thick: 40, line: (side) => `M${side * 92 - 36} 12q36 -42 72 0` },
  shrug: { thick: 42, line: (side) => `M${8 + side * 92} 6v24`, once: "M58 -58q42 -24 84 0" },
  downcast: { thick: 40, line: (side) => `M${side * 54} -56L${side * 130} -26M${side * 88} 22v14` },
};
const ROOM = { w: 320, h: 240 };
const NARROW = 0.08;

const lookOf = (gaze: Gaze, mood: Mood) => {
  const { thick, line, once = "" } = mood === "calm" ? CALM[gaze] : ((gaze !== "person" && VISOR[mood]) || MOODS[mood]);
  return { d: line(-1) + line(1) + once, strokeWidth: thick };
};

const MoodPath = Animated.createAnimatedComponent(Path);

/** `look` moves the lines past React: a face that changes builds no picture anew. */
function Drawn({ w, who, d, strokeWidth, look }: { w: number; who: Figure["who"]; d: string; strokeWidth: number; look?: ComponentProps<typeof MoodPath>["animatedProps"] }) {
  return (
    <Svg width={(ROOM.w * w) / 1000} height={(ROOM.h * w) / 1000} preserveAspectRatio="xMidYMid meet" viewBox={`${-ROOM.w / 2} ${-ROOM.h / 2} ${ROOM.w} ${ROOM.h}`}>
      <MoodPath d={d} stroke={Enamel.eyes[who]} strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" fill="none" animatedProps={look} />
    </Svg>
  );
}

/** Opens onto each new mood, so an eye is never seen to change its shape. */
function Moody({ w, who, gaze, mood }: { w: number; who: Figure["who"]; gaze: Gaze; mood: Mood }) {
  const reduceMotion = usePrefersReducedMotion();
  const open = useOwnedValue(1);
  const [first] = useState(() => lookOf(gaze, mood));
  const now = useOwnedValue(first);
  const last = useRef(mood);
  useEffect(() => {
    if (last.current === mood) return;
    last.current = mood;
    now.set(lookOf(gaze, mood));
    if (reduceMotion) return;
    open.set(NARROW);
    open.set(withTiming(1, { duration: Motion.duration.notice, easing: Easing.out(Easing.cubic), reduceMotion: ReduceMotion.Never }));
  }, [gaze, mood, now, open, reduceMotion]);
  const opening = useAnimatedStyle(() => ({ transform: [{ scaleY: open.get() }] }));
  const look = useAnimatedProps(() => now.get());
  return (
    <Animated.View testID={`eyes-${mood}`} style={opening}>
      <Drawn w={w} who={who} d={first.d} strokeWidth={first.strokeWidth} look={look} />
    </Animated.View>
  );
}

/**
 * The eyes of every figure there is, about the point between them. Lines and not pictures: sharp at any size, on
 * screen with the face, and a mood costs no download. `mood` left out is for a figure nothing happens to.
 */
export function Eyes({ x, y, w, who, gaze, mood, looking, style }: { x: number; y: number; w: number; who: Figure["who"]; gaze: Gaze; mood?: Mood; /** Moves them, for a figure that follows what goes on. */ looking?: ComponentProps<typeof Animated.View>["style"]; style?: StyleProp<ViewStyle> }) {
  return (
    <Animated.View style={[styles.eyes, { left: x - (ROOM.w * w) / 2000, top: y - (ROOM.h * w) / 2000 }, style, looking]}>
      {mood === undefined ? <Drawn w={w} who={who} {...lookOf(gaze, "calm")} /> : <Moody w={w} mood={mood} who={who} gaze={gaze} />}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  eyes: { position: "absolute", pointerEvents: "none" },
});
