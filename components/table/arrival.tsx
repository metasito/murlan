import React, { useState, type ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import Animated, { useAnimatedReaction, useAnimatedStyle, type FrameInfo, type SharedValue } from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { FRAME_TALL } from "@/components/parts/Frame";
import { botDifficultyOf, type Figure } from "@/components/parts/figureModel";
import { Portrait } from "@/components/parts/Portrait";
import { Room } from "@/components/parts/Room";
import { ARRIVAL_FOR, hung, lookedDown, roomPose, seatPose, tablePose, takeArrival, type PortraitPlace, type TableArrival } from "@/components/table/arrivalModel";
import type { Rect } from "@/components/tableLayout";
import { a11yHidden } from "@/lib/a11y";
import { usePrefersReducedMotion } from "@/lib/accessibility";
import { useDuring, useOwnedValue } from "@/lib/motion";
import { webDeps } from "@/lib/platform";
import { Layer } from "@/lib/theme";
import { matchRoom } from "@/lib/timeline/matchEnding";

export interface Arrival extends TableArrival {
  clock: SharedValue<number>;
}

const PERSPECTIVE = 900;
const TURN_PERSPECTIVE = 7;

/** Frames drawn with the room still standing, before the way begins: a table's first mount can take longer than all of it. */
const STILL_FRAMES = 2;
/** The most one frame moves the clock on: a slow frame slows the way instead of skipping it. */
const LONGEST_FRAME = 50;

function arrivalStepper(clock: SharedValue<number>, drawn: SharedValue<number>) {
  return ({ timeSincePreviousFrame }: FrameInfo) => {
    "worklet";
    if (drawn.value < STILL_FRAMES) {
      drawn.value += 1;
      return true;
    }
    clock.value = Math.min(ARRIVAL_FOR, clock.value + Math.min(LONGEST_FRAME, timeSincePreviousFrame ?? 0));
    return clock.value < ARRIVAL_FOR;
  };
}

/** The way from the room this table was set in, if it opened out of one; the clock runs once, from the first frames drawn. */
export function useArrival(): Arrival | null {
  const reduceMotion = usePrefersReducedMotion();
  const [from] = useState(() => {
    const taken = takeArrival();
    return reduceMotion ? null : taken;
  });
  const clock = useOwnedValue(from ? 0 : ARRIVAL_FOR);
  const drawn = useOwnedValue(0);
  const [step] = useState(() => arrivalStepper(clock, drawn));
  useDuring(step, from !== null);
  return from && { ...from, clock };
}

const centre = ({ x, y, w }: PortraitPlace) => ({ x: x + w / 2, y: y + (w * FRAME_TALL) / 2, w });

function leaning(k: number, height: number) {
  "worklet";
  const { y, scale, lean } = tablePose(k, height);
  return { transform: [{ perspective: PERSPECTIVE }, { translateY: y }, { rotateX: `${lean}deg` }, { scale }] };
}

/** The table coming up from under the room, leaning away until the camera is above it. */
export function useTableRise(arrival: Arrival | null, height: number) {
  const clock = arrival?.clock;
  return useAnimatedStyle(() => {
    if (!clock) return {};
    return leaning(lookedDown(clock.value), height);
  });
}

/** The table going back down as the camera looks up from it into the room its match ends in; `ending` is `matchRoom`'s clock. */
export function useTableSinking(ending: SharedValue<number>, height: number) {
  return useAnimatedStyle(() => leaning(1 - matchRoom(ending.value), height));
}

/** What hangs from the top edge, let down once the table stands. */
export function useHung(arrival: Arrival | null, drop: number) {
  const clock = arrival?.clock;
  return useAnimatedStyle(() => (clock ? { transform: [{ translateY: (hung(clock.value) - 1) * drop }] } : {}));
}

/** What is written on the table or stands at its edge, once the table lies still under the camera. */
export function useStanding(arrival: Arrival | null) {
  const clock = arrival?.clock;
  return useAnimatedStyle(() => (clock ? { opacity: Math.min(1, Math.max(0, hung(clock.value))) } : {}));
}

export interface SeatComing {
  clock: SharedValue<number>;
  order: number;
  from: PortraitPlace;
}

/** A seat at the table, on its way from its portrait in the room. */
export function useSeatComing(coming: SeatComing | undefined, at: Rect) {
  const clock = coming?.clock;
  const order = coming?.order ?? 0;
  const from = coming && centre(coming.from);
  const to = { x: at.x + at.w / 2, y: at.y + at.h / 2, w: at.w };
  return useAnimatedStyle(() => {
    if (!clock || !from) return {};
    const { dx, dy, medal, turn, seated } = seatPose(clock.value, order, from, to);
    return { opacity: seated ? 1 : 0, transform: [{ translateX: dx }, { translateY: dy }, { perspective: to.w * TURN_PERSPECTIVE }, { rotateY: `${turn}deg` }, { scale: medal }] };
  });
}

export interface Leaving {
  name: string;
  look: Figure;
  from: PortraitPlace;
  /** The middle and width of where they sit. */
  to: { x: number; y: number; w: number };
  order: number;
}

function LeavingPortrait({ name, look, from, to, order, clock }: Leaving & { clock: SharedValue<number> }) {
  const start = centre(from);
  const style = useAnimatedStyle(() => {
    const { dx, dy, portrait, turn, seated } = seatPose(clock.value, order, start, to);
    return {
      opacity: seated ? 0 : 1,
      transform: [
        { translateX: to.x + dx - start.x },
        { translateY: to.y + dy - start.y },
        { perspective: from.w * TURN_PERSPECTIVE },
        { rotateY: `${turn}deg` },
        { scale: portrait },
      ],
    };
  });
  return (
    <Animated.View style={[styles.portrait, { left: from.x, top: from.y, width: from.w, height: from.w * FRAME_TALL }, style]}>
      <Portrait name={name} look={look} difficulty={botDifficultyOf(name)} w={from.w} />
    </Animated.View>
  );
}

function Gone({ clock, children }: { clock: SharedValue<number>; children: ReactNode }) {
  const [gone, setGone] = useState(false);
  useAnimatedReaction(
    () => clock.value >= ARRIVAL_FOR,
    (over) => {
      if (over) scheduleOnRN(setGone, true);
    },
    webDeps([clock])
  );
  return gone ? null : children;
}

/** The room going up out of sight with the portraits that were in it, until each is its own seat at the table. */
export function LeavingRoom({ arrival, height, portraits }: { arrival: Arrival; height: number; portraits: readonly Leaving[] }) {
  const { clock, mode } = arrival;
  const room = useAnimatedStyle(() => {
    const { y, scale } = roomPose(lookedDown(clock.value), height);
    return { transform: [{ translateY: y }, { scale }] };
  });
  return (
    <Gone clock={clock}>
      <View testID="leaving-room" pointerEvents="none" {...a11yHidden()} style={[StyleSheet.absoluteFill, styles.over]}>
        <Animated.View style={[StyleSheet.absoluteFill, styles.room, room]}>
          <Room mode={mode} />
        </Animated.View>
        {portraits.map((one) => (
          <LeavingPortrait key={one.name} {...one} clock={clock} />
        ))}
      </View>
    </Gone>
  );
}

const styles = StyleSheet.create({
  over: { zIndex: Layer.table, overflow: "hidden" },
  room: { transformOrigin: "50% 100%" },
  portrait: { position: "absolute" },
});
