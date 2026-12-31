import React, { useEffect, useState, type ComponentProps } from "react";
import { Platform, StyleSheet, View } from "react-native";
import { Gradient } from "@/components/parts/Gradient";
import Animated, { ReduceMotion, useAnimatedStyle, withTiming, type SharedValue } from "react-native-reanimated";
import { roomSeen } from "@/components/homeCardField";
import { WAYS_TO_PLAY, type HomeMode } from "@/components/homeMenuModel";
import { beatAt, type Flight } from "@/components/parts/camera";
import { a11yHidden } from "@/lib/a11y";
import { usePrefersReducedMotion } from "@/lib/accessibility";
import { ownLayer, underway, useOwnedValue } from "@/lib/motion";
import { usePicture } from "@/lib/pictures";
import { useOrientedWindow } from "@/lib/device/orientation";
import { drawnFrom, inTwo, useSharpest } from "@/lib/sharp";
import { Menu, motionMs, withAlpha } from "@/lib/theme";
import { evenly } from "@/lib/evenly";

const WEB = Platform.OS === "web";
const ROOMS: Record<HomeMode, () => number> = {
  online: inTwo(2880, () => require("../assets/images/home/room_online.webp") as number, () => require("../assets/images/home/large/room_online.webp") as number),
  friends: inTwo(2880, () => require("../assets/images/home/room_friends.webp") as number, () => require("../assets/images/home/large/room_friends.webp") as number),
  offline: inTwo(2880, () => require("../assets/images/home/room_bots.webp") as number, () => require("../assets/images/home/large/room_bots.webp") as number),
  passAndPlay: inTwo(2880, () => require("../assets/images/home/room_passAndPlay.webp") as number, () => require("../assets/images/home/large/room_passAndPlay.webp") as number),
};

interface Size { width: number; height: number }

/** How wide a room's picture is to its height: it covers the window, and holds no more of the wall than that ever shows (`WALL_SEEN` in scripts/art/menus/finish.py). */
const ROOM_WIDE = 2880 / 1331;
/** Of what the window leaves out of it, the share past its left and past its top, so that the suit pressed into it lies behind the cards and no edge of it under the words. */
const PAST = { left: 0.39, top: 0.55 };
const drawnWide = ({ width, height }: Size) => Math.max(width, height * ROOM_WIDE);
const roomBox = (window: Size) => {
  const width = drawnWide(window);
  const height = width / ROOM_WIDE;
  return { left: PAST.left * (window.width - width), top: PAST.top * (window.height - height), width, height };
};
/** The most of a phone's height on its side: its app keeps every wall small. Everything else keeps large only the walls in sight, since all four are over a hundred megabytes decoded. */
const PHONE_TALL = 500;
const askedWide = (window: Size, near: boolean) => (near && (WEB || window.height >= PHONE_TALL) ? drawnWide(window) : 0);

/** What the room behind home is drawn from in this window, to fetch before it is shown. */
export const backdropPictures = (mode: HomeMode, window: Size, density: number): number[] => drawnFrom(ROOMS[mode](), askedWide(window, true), density);

/** The rooms already drawn once: a screen opened in one of them shows its picture at once, so the room seems never to have left. */
const seen = new Set<HomeMode>();

/** Its own plain colour, which needs nothing from the network, and its picture over that once it is in. */
function Room({ mode, index, turn, front, near, pictured }: { mode: HomeMode; index: number; turn: SharedValue<number>; front: boolean; near: boolean; pictured: boolean }) {
  const covers = useAnimatedStyle(() => {
    const seen = roomSeen(index, turn.get());
    return { opacity: seen, ...ownLayer(underway(seen)) };
  });
  return (
    <Animated.View testID={`home-wall-${mode}`} style={[StyleSheet.absoluteFill, covers]}>
      <Gradient colors={Menu.room[mode]} angle={CORNERWARDS} style={StyleSheet.absoluteFill} />
      {pictured && <RoomPicture mode={mode} front={front} near={near} />}
    </Animated.View>
  );
}

function RoomPicture({ mode, front, near }: { mode: HomeMode; front: boolean; /** In front, or seen until the one in front has covered it. */ near: boolean }) {
  const reduceMotion = usePrefersReducedMotion();
  const picture = useOwnedValue(seen.has(mode) ? 1 : 0);
  const shown = useAnimatedStyle(() => ({ opacity: picture.get() }));
  const window = useOrientedWindow();
  const source = useSharpest(ROOMS[mode](), askedWide(window, near));
  // One copy stands until the other has been drawn over it, so the wall never blinks between the two.
  const [standing, setStanding] = useState(source);
  const size = (copy: number) => (copy === ROOMS[mode]() ? "small" : "large");
  const came = () => {
    picture.set(seen.has(mode) || !front ? 1 : withTiming(1, { duration: motionMs("reveal", reduceMotion), reduceMotion: ReduceMotion.Never }));
    seen.add(mode);
    setStanding(source);
  };
  return (
    <>
      {standing !== source && <Copy key={size(standing)} source={standing} style={[roomBox(window), shown]} />}
      <Copy key={size(source)} testID={`home-room-${mode}`} source={source} style={[roomBox(window), shown]} onCame={came} />
    </>
  );
}

function Copy({ source, style, testID, onCame }: { source: number; style: ComponentProps<typeof Animated.Image>["style"]; testID?: string; onCame?: () => void }) {
  const { asked, onError, onLoad } = usePicture(source);
  return (
    <Animated.Image
      key={asked}
      testID={testID}
      source={source}
      resizeMode="stretch"
      fadeDuration={0}
      style={[styles.room, style]}
      onError={onError}
      onLoad={() => {
        onLoad?.();
        onCame?.();
      }}
    />
  );
}

/** The rooms behind the home menu, one for each card: they turn with the hand, so a colour comes in as its card does. */
export function HomeBackdrop({ mode, turn, warm = false, flight }: { mode: HomeMode; /** How far the hand is turned; without one the room of `mode` simply stands. */ turn?: SharedValue<number>; /** Every room's picture may be fetched, not only those that have been in front. */ warm?: boolean; flight?: Flight }) {
  const nearer = useAnimatedStyle(() => ({ transform: [...evenly(flight ? 1 + beatAt("dolly", flight.clock.get(), flight.heading.get()) * NEARER : 1)] }));
  const index = WAYS_TO_PLAY.indexOf(mode);
  const still = useOwnedValue(index);
  useEffect(() => still.set(index), [index, still]);
  const [been, setBeen] = useState<readonly HomeMode[]>([mode]);
  if (!been.includes(mode)) setBeen([...been, mode]);
  const [near, setNear] = useState<readonly HomeMode[]>([mode]);
  if (near[0] !== mode) setNear([mode, near[0]]);

  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none" {...a11yHidden()}>
      <Animated.View style={[StyleSheet.absoluteFill, nearer]}>
        {WAYS_TO_PLAY.map((way, i) => (
          <Room key={way} mode={way} index={i} turn={turn ?? still} front={way === mode} near={near.includes(way)} pictured={warm || been.includes(way)} />
        ))}
      </Animated.View>
      <Gradient colors={SIDE_SHADE} locations={SIDE_STOPS} angle={90} style={StyleSheet.absoluteFill} />
      <Gradient colors={FOOT_SHADE} locations={FOOT_STOPS} style={StyleSheet.absoluteFill} />
    </View>
  );
}

/** How much larger the room behind the cards grows as the camera passes through it. */
const NEARER = 0.46;
/** From the head's left corner to the foot's right one, on a phone lying down. */
const CORNERWARDS = 115;
/** The words keep a quiet, darker side of the room, and the links a darker foot, whatever its colour. */
const SIDE_SHADE = [withAlpha(Menu.shade, 0.34), withAlpha(Menu.shade, 0.2), withAlpha(Menu.shade, 0)] as const;
const SIDE_STOPS = [0, 0.3, 0.55] as const;
const FOOT_SHADE = [withAlpha(Menu.shade, 0), withAlpha(Menu.shade, 0.42)] as const;
const FOOT_STOPS = [0.74, 1] as const;

const styles = StyleSheet.create({
  room: { position: "absolute", transform: [{ scaleX: -1 }] },
});
