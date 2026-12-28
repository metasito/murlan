import React, { useCallback, useEffect, useLayoutEffect, useState, type ReactNode } from "react";
import { Platform, StyleSheet, View } from "react-native";
import Animated, { useAnimatedReaction, useAnimatedStyle, useDerivedValue, type FrameInfo, type SharedValue } from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { FRAME_TALL } from "@/components/parts/Frame";
import { botDifficultyOf, type Figure } from "@/components/parts/figureModel";
import { Portrait } from "@/components/parts/Portrait";
import { ARRIVAL_FOR, ARRIVAL_PACE, seatPose, takeArrival, awaitedArrival, turnStyle, type PortraitPlace, type Sits, type TableArrival, written } from "@/components/table/arrivalModel";
import { Wall } from "@/components/table/wall";
import { tableLit } from "@/components/table/wallModel";
import type { Rect } from "@/components/tableLayout";
import { a11yHidden } from "@/lib/a11y";
import { usePrefersReducedMotion } from "@/lib/accessibility";
import { ownLayer, underway, useDuring, useOwnedValue } from "@/lib/motion";
import { onePlane } from "@/lib/onePlane";
import { webDeps } from "@/lib/platform";
import { Layer } from "@/lib/theme";

export interface Arrival extends TableArrival {
  /** At 0 until the way begins. */
  clock: SharedValue<number>;
  onDrawn: () => void;
}

/** Frames drawn with the room still standing, before the way begins: a table's first mount can take longer than all of it. */
const STILL_FRAMES = 2;
/** The most of one frame that moves the clock on: a slow frame slows the way instead of skipping it. */
const LONGEST_FRAME = 50;

/** A picture that has to be fetched is waited for no longer than this. */
const DRAWN_BY = Platform.OS === "web" ? 400 : 0;

function arrivalStepper(clock: SharedValue<number>, drawn: SharedValue<number>, ready: SharedValue<boolean>) {
  return ({ timeSincePreviousFrame }: FrameInfo) => {
    "worklet";
    if (!ready.value || drawn.value < STILL_FRAMES) {
      if (ready.value) drawn.value += 1;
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
  const ready = useOwnedValue(DRAWN_BY === 0);
  const onDrawn = useCallback(() => ready.set(true), [ready]);
  useEffect(() => {
    if (!from) return;
    const late = setTimeout(onDrawn, DRAWN_BY);
    return () => clearTimeout(late);
  }, [from, onDrawn]);
  const [step] = useState(() => arrivalStepper(clock, drawn, ready));
  useDuring(step, from !== null);
  return from && { ...from, clock, onDrawn };
}

function flat({ opacity, transform }: ReturnType<typeof turnStyle>) {
  "worklet";
  return { opacity, transform: onePlane(transform) };
}

const centre = ({ x, y, w }: PortraitPlace) => ({ x: x + w / 2, y: y + (w * FRAME_TALL) / 2, w });

/** What lies on a table nobody was seen coming to: there once the wall lies still under it. */
export function useTableLit(arrival: Arrival | null) {
  const clock = arrival?.clock;
  return useAnimatedStyle(() => ({ opacity: clock ? tableLit(clock.value / ARRIVAL_FOR) : 1 }));
}

/** What is written on the table or stands at its edge, once the table lies still under the camera. */
export function useStanding(arrival: { clock: SharedValue<number> } | null | undefined) {
  const clock = arrival?.clock;
  return useAnimatedStyle(() => ({ opacity: clock ? written(clock.value) : 1 }));
}

export interface SeatComing {
  clock: SharedValue<number>;
  sits: Sits;
  from: PortraitPlace;
}

/** A seat at the table, on its way from its portrait in the room. */
export function useSeatComing(coming: SeatComing | undefined, at: Rect) {
  const clock = coming?.clock;
  const sits = coming?.sits ?? "top";
  const from = coming && centre(coming.from);
  const to = { x: at.x + at.w / 2, y: at.y + at.h / 2, w: at.w };
  return useAnimatedStyle(() => {
    if (!clock || !from) return {};
    return { ...flat(turnStyle(seatPose(clock.value, sits, from, to), "medal", to, to)), ...ownLayer(underway(clock.value / ARRIVAL_FOR)) };
  });
}

export interface Leaving {
  name: string;
  look: Figure;
  from: PortraitPlace;
  /** The middle and width of where they sit. */
  to: { x: number; y: number; w: number };
  sits: Sits;
}

function LeavingPortrait({ name, look, from, to, sits, clock }: Leaving & { clock: SharedValue<number> }) {
  const start = centre(from);
  const style = useAnimatedStyle(() => ({ ...flat(turnStyle(seatPose(clock.value, sits, start, to), "portrait", to, start)), ...ownLayer(underway(clock.value / ARRIVAL_FOR)) }));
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

const PAINTED: readonly Sits[] = ["left", "top", "right", "bottom"];

/** The room lying down into the table, and those who stood in it going to their seats round it, until each is that seat. */
export function LeavingRoom({ arrival, rim, portraits }: { arrival: Arrival; rim: Rect; portraits: readonly Leaving[] }) {
  const { clock, mode, onDrawn } = arrival;
  const gone = useDerivedValue(() => clock.value / ARRIVAL_FOR);
  return (
    <Gone clock={clock}>
      <View testID="leaving-room" pointerEvents="none" {...a11yHidden()} style={[StyleSheet.absoluteFill, styles.over]}>
        <Wall mode={mode} rim={rim} gone={gone} onDrawn={onDrawn} />
        {PAINTED.flatMap((sits) => portraits.filter((one) => one.sits === sits)).map((one) => (
          <LeavingPortrait key={one.name} {...one} clock={clock} />
        ))}
      </View>
    </Gone>
  );
}

const styles = StyleSheet.create({
  over: { zIndex: Layer.table, overflow: "hidden" },
  portrait: { position: "absolute" },
});
