import React, { createContext, useContext, type ReactNode } from "react";
import { StyleSheet, type StyleProp, type ViewStyle } from "react-native";
import Animated, { useAnimatedStyle } from "react-native-reanimated";
import { beatAt, type Beat, type Flight } from "@/components/parts/camera";
import { useLeft } from "@/components/rooms/leaving";
import { useOrientedWindow } from "@/lib/device/orientation";
import { onePlane } from "@/lib/onePlane";
import { clamp01 } from "@/lib/timeline/easing";
import { evenly } from "@/lib/evenly";

const FlightContext = createContext<Flight | null>(null);

/** Everything under this is on its way in or out with the camera; under none it is simply there. */
export const FlightProvider = FlightContext.Provider;
export const useFlight = (): Flight | null => useContext(FlightContext);

/** How small a thing stands while it is still deep in the room. */
const DEEP = 0.55;

interface ArrivingProps {
  beat: Beat;
  /** Its upper left corner, from which it comes out of the middle of the window. */
  x: number;
  y: number;
  /** Turns round its left edge as a door does, rather than coming out of the depth. */
  door?: boolean;
  style?: StyleProp<ViewStyle>;
  children: ReactNode;
}

function Flown({ flight, beat, x, y, door, style, children }: ArrivingProps & { flight: Flight }) {
  const { width, height } = useOrientedWindow();
  const moving = useAnimatedStyle(() => {
    const e = beatAt(beat, flight.clock.get(), flight.heading.get());
    if (door) return { opacity: e > 0.02 ? 1 : 0, transform: onePlane([{ perspective: 400 }, { rotateY: `${(1 - e) * -100}deg` }]) };
    // Words that moved would run through what stands beside them.
    const size = beat === "words" ? 1 : DEEP + (1 - DEEP) * e;
    return {
      opacity: clamp01(e * 3 - 0.4),
      transform: [{ translateX: (width / 2 - x) * (1 - size) }, { translateY: (height / 2 - y) * (1 - size) }, ...evenly(size)],
    };
  });
  return <Animated.View style={[styles.corner, { left: x, top: y }, style, moving]}>{children}</Animated.View>;
}

function Standing({ x, y, door, style, children }: ArrivingProps) {
  // The one door of a room is its way back, which every room has in the same place.
  const gone = useLeft(door);
  const leaving = useAnimatedStyle(() => ({ opacity: gone ? 1 - gone.get() : 1 }));
  return <Animated.View style={[styles.corner, { left: x, top: y }, style, leaving]}>{children}</Animated.View>;
}

/** One thing in a room, at `x`, `y`, coming forward out of the depth when the camera goes in. */
export function Arriving(props: ArrivingProps) {
  const flight = useFlight();
  if (flight) return <Flown {...props} flight={flight} />;
  return <Standing {...props} />;
}

const styles = StyleSheet.create({
  corner: { position: "absolute", transformOrigin: "0% 0%" },
});
