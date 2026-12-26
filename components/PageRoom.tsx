import React, { createContext, useContext, type ReactNode } from "react";
import { StyleSheet, type StyleProp, type ViewStyle } from "react-native";
import Animated, { useAnimatedStyle } from "react-native-reanimated";
import type { HomeMode } from "@/components/homeMenuModel";
import { usePageFlight } from "@/components/pageFlight";
import { InPageModal } from "@/components/pageLayer";
import { beatAt, type Beat, type Flight } from "@/components/parts/camera";
import { RoomBackdrop } from "@/components/RoomBackdrop";
import { RoomModeProvider } from "@/components/roomMode";
import { clamp01 } from "@/lib/timeline/easing";
import { evenly } from "@/lib/evenly";

const Flights = createContext<{ arrival: Flight; departure: Flight } | null>(null);

/** How small a page's thing stands while it is still deep in the room: it is most of the window, and a seat in a room is not. */
const DEEP = 0.78;
/** How far past its own size it grows as the camera goes by it. */
const NEARER = 0.16;
/** How much of its way it is seen through: past that it only grows. */
const FAINT = 0.4;

function Moved({ arrival, departure, beat, style, children }: { arrival: Flight; departure: Flight; beat: Beat; style?: StyleProp<ViewStyle>; children: ReactNode }) {
  const moving = useAnimatedStyle(() => {
    const here = beatAt(beat, arrival.clock.get(), arrival.heading.get());
    const gone = beatAt("hush", departure.clock.get(), departure.heading.get());
    const seen = arrival.heading.get() > 0 ? clamp01(here / FAINT) : beatAt("seen", arrival.clock.get(), -1);
    return { opacity: seen * (1 - gone), transform: [...evenly((DEEP + (1 - DEEP) * here) * (1 + NEARER * gone))] };
  });
  return (
    <Animated.View pointerEvents="box-none" style={[style, moving]}>
      {children}
    </Animated.View>
  );
}

/** One thing of a page, which the camera comes to on `beat`, and goes by on its way to a page over this one. */
export function Comes({ beat, style, children }: { beat: Beat; style?: StyleProp<ViewStyle>; children: ReactNode }) {
  const flights = useContext(Flights);
  if (!flights) return <Animated.View pointerEvents="box-none" style={style}>{children}</Animated.View>;
  return <Moved {...flights} beat={beat} style={style}>{children}</Moved>;
}

/** The room a page stands in, and the camera's way into it: past the screen it was opened from, and back. */
export function PageRoom({ mode: named, ground, children }: { /** Without one, the room of the screen it was opened from. */ mode?: HomeMode; /** What it stands on instead of the room's own floor, from edge to edge. */ ground?: ReactNode; children: ReactNode }) {
  const { arrival, departure, through, mode } = usePageFlight(named, useContext(InPageModal));
  const room = useAnimatedStyle(() => ({ opacity: through ? beatAt("floor", arrival.clock.get(), arrival.heading.get()) : 1 }));
  return (
    <RoomModeProvider mode={mode}>
      <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, room]}>
        <RoomBackdrop />
        {ground}
      </Animated.View>
      <Flights.Provider value={{ arrival, departure }}>{children}</Flights.Provider>
    </RoomModeProvider>
  );
}
