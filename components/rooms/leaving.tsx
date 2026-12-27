import React, { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import Animated, { useAnimatedStyle, withTiming, type SharedValue } from "react-native-reanimated";
import type { HomeMode } from "@/components/homeMenuModel";
import { standRoom, type SeatPlaces } from "@/components/rooms/flightPlan";
import { usePrefersReducedMotion } from "@/lib/accessibility";
import { useIsLandscape } from "@/lib/device/orientation";
import { useOwnedValue } from "@/lib/motion";
import { useInFront } from "@/lib/useInFront";
import { Motion } from "@/lib/theme";

interface Leaving {
  /** 0 while the room stands, 1 once only its players do. */
  gone: SharedValue<number>;
  stand: (seats: SeatPlaces) => void;
}
const LeavingContext = createContext<Leaving | null>(null);

/** A room on the screen, which the table opened next comes out of; one still flown into is not. */
export function LeavingProvider({ mode, stands, children }: { mode: HomeMode; stands: boolean; children: ReactNode }) {
  const gone = useOwnedValue(0);
  const seats = useRef<SeatPlaces>([]);
  const reduceMotion = usePrefersReducedMotion();
  const lying = useIsLandscape();
  const [going, setGoing] = useState(false);
  const inFront = useInFront();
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
  useEffect(() => {
    if (!brings) return;
    return standRoom({
      mode,
      seats: () => seats.current,
      leave(then) {
        setGoing(true);
        gone.set(withTiming(1, { duration: Motion.duration.tap }));
        // Not after it: a table is made in slices for longer than this takes, and nothing would move meanwhile.
        then();
      },
    });
  }, [brings, gone, mode]);
  const value = useMemo(() => ({ gone, stand: (now: SeatPlaces) => void (seats.current = now) }), [gone]);
  return (
    <LeavingContext.Provider value={value}>
      <View style={styles.whole} pointerEvents={going ? "none" : "box-none"}>{children}</View>
    </LeavingContext.Provider>
  );
}

/** Who stands where in this room, by seat; null where nobody does. */
export function useStandsHere(places: SeatPlaces): void {
  const leaving = useContext(LeavingContext);
  useEffect(() => {
    leaving?.stand(places);
  });
}

/** What of everything but the players is still there. */
export function useLeft(): SharedValue<number> | null {
  return useContext(LeavingContext)?.gone ?? null;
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
