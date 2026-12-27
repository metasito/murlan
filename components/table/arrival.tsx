import React, { useLayoutEffect, useState, type ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import Animated, { useAnimatedReaction, useAnimatedStyle, type FrameInfo, type SharedValue } from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { FRAME_TALL } from "@/components/parts/Frame";
import { botDifficultyOf, type Figure } from "@/components/parts/figureModel";
import { Portrait } from "@/components/parts/Portrait";
import { Room } from "@/components/parts/Room";
import { ARRIVAL_FOR, ARRIVAL_PACE, lookedDown, roomPose, seatPose, tablePose, takeArrival, awaitedArrival, turnStyle, type PortraitPlace, type TableArrival, written } from "@/components/table/arrivalModel";
import type { Rect } from "@/components/tableLayout";
import { a11yHidden } from "@/lib/a11y";
import { usePrefersReducedMotion } from "@/lib/accessibility";
import { useDuring, useOwnedValue } from "@/lib/motion";
import { onePlane } from "@/lib/onePlane";
import { webDeps } from "@/lib/platform";
import { Layer } from "@/lib/theme";
import { matchRoom } from "@/lib/timeline/matchEnding";
import { evenly } from "@/lib/evenly";

export interface Arrival extends TableArrival {
  clock: SharedValue<number>;
}

const PERSPECTIVE = 900;

/** Frames drawn with the room still standing, before the way begins: a table's first mount can take longer than all of it. */
const STILL_FRAMES = 2;
/** The most of one frame that moves the clock on: a slow frame slows the way instead of skipping it. */
const LONGEST_FRAME = 50;

function arrivalStepper(clock: SharedValue<number>, drawn: SharedValue<number>) {
  return ({ timeSincePreviousFrame }: FrameInfo) => {
    "worklet";
    if (drawn.value < STILL_FRAMES) {
      drawn.value += 1;
      return true;
    }
    clock.value = Math.min(ARRIVAL_FOR, clock.value + ARRIVAL_PACE * Math.min(LONGEST_FRAME, timeSincePreviousFrame ?? 0));
    return clock.value < ARRIVAL_FOR;
  };
}

/** The way from the room this table was set in, if it opened out of one; the clock runs once, from the first frames drawn. */
export function useArrival(): Arrival | null {
  const reduceMotion = usePrefersReducedMotion();
  const [from] = useState(() => (reduceMotion ? null : awaitedArrival()));
  useLayoutEffect(() => void takeArrival(), []);
  const clock = useOwnedValue(from ? 0 : ARRIVAL_FOR);
  const drawn = useOwnedValue(0);
  const [step] = useState(() => arrivalStepper(clock, drawn));
  useDuring(step, from !== null);
  return from && { ...from, clock };
}

function flat({ opacity, transform }: ReturnType<typeof turnStyle>) {
  "worklet";
  return { opacity, transform: onePlane(transform) };
}

const centre = ({ x, y, w }: PortraitPlace) => ({ x: x + w / 2, y: y + (w * FRAME_TALL) / 2, w });

/** Flat under the camera a table takes no part in perspective, which alone would hold it in a layer of its own. */
const FLAT = { transform: [{ translateY: 0 }] };

function leaning(k: number, height: number) {
  "worklet";
  if (k === 1) return FLAT;
  const { y, scale, lean } = tablePose(k, height);
  return { transform: onePlane([{ perspective: PERSPECTIVE }, { translateY: y }, { rotateX: `${lean}deg` }, { scale }]) };
}

/** The table coming up from under the room, leaning away until the camera is above it. */
export function useTableRise(arrival: Arrival | null, height: number) {
  const clock = arrival?.clock;
  return useAnimatedStyle(() => {
    if (!clock) return {};
    return leaning(lookedDown(clock.value), height);
  });
}

/**
 * The table going back down as the camera looks up from it into the room its match ends in; `ending` is `matchRoom`'s
 * clock. It stays on its view between matches: on web an animated style taken off a view leaves its last transform there,
 * and the next match's table out of sight.
 */
export function useTableSinking(ending: SharedValue<number>, height: number) {
  return useAnimatedStyle(() => leaning(1 - matchRoom(ending.value), height));
}

/** What is written on the table or stands at its edge, once the table lies still under the camera. */
export function useStanding(arrival: { clock: SharedValue<number> } | null | undefined) {
  const clock = arrival?.clock;
  return useAnimatedStyle(() => ({ opacity: clock ? written(clock.value) : 1 }));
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
    return flat(turnStyle(seatPose(clock.value, order, from, to), "medal", to, to));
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
  const style = useAnimatedStyle(() => flat(turnStyle(seatPose(clock.value, order, start, to), "portrait", to, start)));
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
export function LeavingRoom({ arrival, height, portraits, over }: { arrival: Arrival; height: number; portraits: readonly Leaving[]; /** What lies on the table comes up with it, from under the room. */ over: boolean }) {
  const { clock, mode } = arrival;
  const room = useAnimatedStyle(() => {
    const { y, scale } = roomPose(lookedDown(clock.value), height);
    return { transform: [{ translateY: y }, ...evenly(scale)] };
  });
  return (
    <Gone clock={clock}>
      <View testID="leaving-room" pointerEvents="none" {...a11yHidden()} style={[StyleSheet.absoluteFill, styles.over, over && styles.overAll]}>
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
  overAll: { zIndex: Layer.moment },
  room: { transformOrigin: "50% 100%" },
  portrait: { position: "absolute" },
});
