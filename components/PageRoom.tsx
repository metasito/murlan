import React, { createContext, useContext, type ReactNode } from "react";
import { StyleSheet, type StyleProp, type ViewStyle } from "react-native";
import Animated, { Easing, ReduceMotion, useAnimatedReaction, useAnimatedStyle, useDerivedValue, withTiming, type SharedValue } from "react-native-reanimated";
import type { HomeMode } from "@/components/homeMenuModel";
import { usePageFlight } from "@/components/pageFlight";
import { InPageModal } from "@/components/pageLayer";
import { beatAt, type Beat, type Flight } from "@/components/parts/camera";
import { liftPose, type Spot } from "@/components/cardLift";
import { RoomBackdrop } from "@/components/RoomBackdrop";
import { RoomModeProvider } from "@/components/roomMode";
import { usePrefersReducedMotion } from "@/lib/accessibility";
import { useZoom } from "@/lib/device/orientation";
import { e2e } from "@/lib/e2eConfig";
import { useOwnedValue } from "@/lib/motion";
import { along, clamp01, eased } from "@/lib/timeline/easing";
import { evenly } from "@/lib/evenly";
import { onePlane } from "@/lib/onePlane";
import { webDeps } from "@/lib/platform";

const Flights = createContext<{ arrival: Flight; departure: Flight; from: Spot | null } | null>(null);

/** How small a page's thing stands while it is still deep in the room: it is most of the window, and a seat in a room is not. */
const DEEP = 0.78;
/** How far past its own size it grows as the camera goes by it. */
const NEARER = 0.16;
/** How much of its way it is seen through: past that it only grows. */
const FAINT = 0.4;

function Moved({ arrival, departure, from, beat, style, children }: { arrival: Flight; departure: Flight; from: Spot | null; beat: Beat; style?: StyleProp<ViewStyle>; children: ReactNode }) {
  const lifts = beat === "card" && from !== null;
  const moving = useAnimatedStyle(() => {
    const here = lifts ? 1 : beatAt(beat, arrival.clock.get(), arrival.heading.get());
    const gone = beatAt("hush", departure.clock.get(), departure.heading.get());
    const seen = arrival.heading.get() > 0 || beat === "card" ? clamp01(here / FAINT) : beatAt("seen", arrival.clock.get(), -1);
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

/** The style that brings the shut card at `card`, in the page's own points, up from what was pressed for it, and takes it back there. */
export function useLift(card: { x: number; y: number; w: number; h: number }) {
  const flights = useContext(Flights);
  const zoom = useZoom();
  const { x, y, w, h } = card;
  const arrival = flights?.arrival;
  const from = flights?.from;
  return useAnimatedStyle(() => {
    if (!arrival || !from) return {};
    const way = beatAt("lift", arrival.clock.get(), arrival.heading.get());
    // A turn of nothing still has a browser keep the card as a picture of its own.
    if (way === 1) return { opacity: 1, transform: [] };
    const pose = liftPose(way, { x: from.x / zoom, y: from.y / zoom }, { middle: { x: x + w / 2, y: y + h / 2 }, w });
    return {
      opacity: pose.opacity,
      transform: onePlane([{ translateX: pose.x }, { translateY: pose.y }, { perspective: pose.eye }, { rotateZ: `${pose.lean}deg` }, { rotateY: `${pose.edge}deg` }, { scale: pose.scale }]),
    };
  }, webDeps([arrival, from, zoom, x, y, w, h]));
}

/** When on the way in a shut card begins to open, and a lifted one, how long that takes, by when on the way out it has shut again, and how long it takes to shut on a way in turned round. */
const OPENS = { from: 340, lifted: 400, ms: 420, shut: 230, turned: 90 };

/** How far the page's one card is open: shut as it comes, open while it is read, and shut again before the camera leaves it. */
export function useOpening(): SharedValue<number> {
  const flights = useContext(Flights);
  const calm = usePrefersReducedMotion() || e2e.noFlight;
  const own = useOwnedValue(calm || !flights ? 1 : 0);
  const turned = useOwnedValue(false);
  const arrival = flights?.arrival;
  const opensAt = flights?.from ? OPENS.lifted : OPENS.from;
  useAnimatedReaction(
    () => calm || !arrival || (arrival.heading.get() > 0 && arrival.clock.get() >= opensAt),
    (now, was) => {
      if (!now || was || own.get() === 1) return;
      own.set(calm ? 1 : withTiming(1, { duration: OPENS.ms, easing: Easing.bezier(0.3, 0, 0.1, 1).factory(), reduceMotion: ReduceMotion.Never }));
    }
  );
  useAnimatedReaction(
    () => (arrival && arrival.heading.get() > 0 ? arrival.clock.get() : 0),
    (now, was) => {
      if (was === null || now >= was || now === 0 || turned.get()) return;
      turned.set(true);
      own.set(withTiming(0, { duration: OPENS.turned, easing: Easing.out(Easing.quad), reduceMotion: ReduceMotion.Never }));
    }
  );
  return useDerivedValue(() => {
    if (!arrival || arrival.heading.get() > 0) return own.get();
    return own.get() * (1 - eased(along(arrival.clock.get(), 0, OPENS.shut), "inOut"));
  });
}

/** The room a page stands in, and the camera's way into it: past the screen it was opened from, and back. */
export function PageRoom({ mode: named, ground, children }: { /** Without one, the room of the screen it was opened from. */ mode?: HomeMode; /** What it stands on instead of the room's own floor, from edge to edge. */ ground?: ReactNode; children: ReactNode }) {
  const { arrival, departure, through, mode, from } = usePageFlight(named, useContext(InPageModal));
  const room = useAnimatedStyle(() => ({ opacity: through ? beatAt("floor", arrival.clock.get(), arrival.heading.get()) : 1 }));
  return (
    <RoomModeProvider mode={mode}>
      <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, room]}>
        <RoomBackdrop />
        {ground}
      </Animated.View>
      <Flights.Provider value={{ arrival, departure, from }}>{children}</Flights.Provider>
    </RoomModeProvider>
  );
}
