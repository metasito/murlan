import React, { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import Animated, { Easing, ReduceMotion, useAnimatedStyle, useDerivedValue, withTiming, type SharedValue } from "react-native-reanimated";
import { absoluteBox } from "@/components/boxStyle";
import { onceTableIn } from "@/components/gameTableSlot";
import type { Box } from "@/components/homeCardField";
import type { HomeMode } from "@/components/homeMenuModel";
import { PAGE_MS } from "@/components/parts/camera";
import { standRoom, thingsBefore, type SeatPlaces } from "@/components/rooms/flightPlan";
import { cameUpInto, whenCameUp } from "@/components/table/leftTable";
import { usePrefersReducedMotion } from "@/lib/accessibility";
import { useIsLandscape } from "@/lib/device/orientation";
import { e2e } from "@/lib/e2eConfig";
import { useOwnedValue } from "@/lib/motion";
import { Motion } from "@/lib/theme";
import { along, eased, mix } from "@/lib/timeline/easing";
import { evenly } from "@/lib/evenly";
import { useInFront } from "@/lib/useInFront";

interface Leaving {
  /** 0 while the room stands, 1 once only its players do. */
  gone: SharedValue<number>;
  /** The same of what only this room has, which comes once the rest has found its place. */
  left: SharedValue<number>;
  /** How far what the room before had too has come from its place there. */
  moved: SharedValue<number>;
  before: ReadonlyMap<string, Box> | null;
  /** How much of all its things is there. */
  shown: SharedValue<number>;
  stand: (seats: SeatPlaces) => void;
  things: Map<string, Box>;
}

/** One room taking the place of another of its own way: what both have goes to its new place, as long as a page is flown out of, and the rest is written last. */
const TAKES = { moves: PAGE_MS.out, written: 200, over: 360 };
const LeavingContext = createContext<Leaving | null>(null);

/** A room on the screen, which the table opened next comes out of; one still flown into is not. */
export function LeavingProvider({ mode, stands, children }: { mode: HomeMode; stands: boolean; children: ReactNode }) {
  const gone = useOwnedValue(0);
  const seats = useRef<SeatPlaces>([]);
  const reduceMotion = usePrefersReducedMotion();
  const lying = useIsLandscape();
  const [before] = useState(() => (stands && !reduceMotion && !e2e.noFlight ? thingsBefore(mode) : null));
  const clock = useOwnedValue(before ? 0 : TAKES.over);
  useEffect(() => {
    if (before) clock.set(withTiming(TAKES.over, { duration: TAKES.over, easing: Easing.linear, reduceMotion: ReduceMotion.Never }));
  }, [before, clock]);
  const moved = useDerivedValue(() => eased(along(clock.get(), 0, TAKES.moves), "inOutSoft"));
  const left = useDerivedValue(() => Math.max(gone.get(), 1 - along(clock.get(), TAKES.written, TAKES.over)));
  const [things] = useState(() => new Map<string, Box>());
  const inFront = useInFront();
  const [empty] = useState(() => stands && !reduceMotion && cameUpInto());
  const shown = useOwnedValue(empty ? 0 : 1);
  useEffect(() => {
    if (inFront && shown.get() < 1) shown.set(withTiming(1, { duration: Motion.duration.shift, reduceMotion: ReduceMotion.Never }));
  }, [inFront, shown]);
  const front = useRef(inFront);
  useEffect(() => void (front.current = inFront), [inFront]);
  const [going, setGoing] = useState(false);
  const [was, setWas] = useState(inFront);
  // A table laid over the room uncovers this same room when it is left.
  if (was !== inFront) {
    setWas(inFront);
    if (inFront) setGoing(false);
  }
  useEffect(() => {
    if (inFront) gone.set(0);
  }, [gone, inFront]);
  const brings = stands && lying && !reduceMotion;
  useEffect(() => (brings ? whenCameUp(() => shown.set(0)) : undefined), [brings, shown]);
  useEffect(() => {
    if (!brings) return;
    return standRoom({
      mode,
      seats: () => seats.current,
      things: () => things,
      inFront: () => front.current,
      leave(then) {
        setGoing(true);
        gone.set(withTiming(1, { duration: Motion.duration.tap }));
        // Not after it: a table is made in slices for longer than this takes, and nothing would move meanwhile.
        onceTableIn(then);
      },
    });
  }, [brings, gone, mode, things]);
  const value = useMemo(() => ({ gone, left, moved, before, shown, things, stand: (now: SeatPlaces) => void (seats.current = now) }), [before, gone, left, moved, shown, things]);
  return (
    <LeavingContext.Provider value={value}>
      <View style={styles.whole} pointerEvents={going ? "none" : "box-none"}>{children}</View>
    </LeavingContext.Provider>
  );
}

/** All that stands in a room, which is come up into empty from a table. */
export function RoomThings({ children }: { children: ReactNode }) {
  const shown = useContext(LeavingContext)?.shown;
  const coming = useAnimatedStyle(() => ({ opacity: shown ? shown.get() : 1 }));
  return (
    <Animated.View testID="room-things" pointerEvents="box-none" style={[StyleSheet.absoluteFill, coming]}>
      {children}
    </Animated.View>
  );
}

/** Who stands where in this room, by seat; null where nobody does. */
export function useStandsHere(places: SeatPlaces): void {
  const leaving = useContext(LeavingContext);
  useEffect(() => {
    leaving?.stand(places);
  });
}

/** How much of everything but the players has left, or has not come yet. `lasting`: the room before had it too, in the same place. */
export function useLeft(lasting = false): SharedValue<number> | null {
  return useContext(LeavingContext)?.[lasting ? "gone" : "left"] ?? null;
}

/** Something at `at` that another room of this way may have as well, under `name`: where that one had it, and how far it has come from there. */
export function useTaken(name: string, at: Box): { from: Box; moved: SharedValue<number> } | null {
  const leaving = useContext(LeavingContext);
  const things = leaving?.things;
  useEffect(() => {
    things?.set(name, at);
    return () => void things?.delete(name);
  });
  const from = leaving?.before?.get(name);
  return useMemo(() => (from && leaving ? { from, moved: leaving.moved } : null), [from, leaving]);
}

/** The thing itself, drawn at `at`; without anything to draw, only said to be there. */
export function Taken({ name, at, children }: { name: string; at: Box; children?: ReactNode }) {
  const taken = useTaken(name, at);
  const gone = useLeft(true);
  const moving = useAnimatedStyle(() => {
    const e = taken ? taken.moved.get() : 1;
    const from = taken ? taken.from : at;
    return { opacity: gone ? 1 - gone.get() : 1, transform: [{ translateX: (1 - e) * (from.x + from.w / 2 - at.x - at.w / 2) }, { translateY: (1 - e) * (from.y + from.h / 2 - at.y - at.h / 2) }, ...evenly(mix(from.w / at.w, 1, e))] };
  });
  return children ? <Animated.View style={[absoluteBox(at), moving]}>{children}</Animated.View> : null;
}

/** Leaves before the table comes. */
export function Leaves({ children }: { children: ReactNode }) {
  const gone = useLeft();
  const going = useAnimatedStyle(() => ({ opacity: gone ? 1 - gone.get() : 1 }));
  return (
    <Animated.View pointerEvents="box-none" style={[StyleSheet.absoluteFill, going]}>
      {children}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  whole: StyleSheet.absoluteFill,
});
