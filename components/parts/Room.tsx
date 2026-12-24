import React from "react";
import { StyleSheet, View } from "react-native";
import { Picture } from "@/components/parts/Picture";
import { LinearGradient } from "expo-linear-gradient";
import type { HomeMode } from "@/components/homeMenuModel";
import { a11yHidden } from "@/lib/a11y";
import { useOrientedWindow } from "@/lib/device/orientation";
import { fetchPictures } from "@/lib/pictures";
import { Menu, RoomGround, withAlpha } from "@/lib/theme";

type Shape = "wide" | "mid" | "tall";
/** Each picture's own width over its height: the one nearest a window is stretched to it. */
const SHAPES: Record<Shape, number> = { wide: 2.1, mid: 1.45, tall: 0.463 };

const INSIDE: Record<HomeMode, Record<Shape, () => number>> = {
  online: {
    wide: () => require("../../assets/images/room/online_wide.webp") as number,
    mid: () => require("../../assets/images/room/online_mid.webp") as number,
    tall: () => require("../../assets/images/room/online_tall.webp") as number,
  },
  friends: {
    wide: () => require("../../assets/images/room/friends_wide.webp") as number,
    mid: () => require("../../assets/images/room/friends_mid.webp") as number,
    tall: () => require("../../assets/images/room/friends_tall.webp") as number,
  },
  offline: {
    wide: () => require("../../assets/images/room/bots_wide.webp") as number,
    mid: () => require("../../assets/images/room/bots_mid.webp") as number,
    tall: () => require("../../assets/images/room/bots_tall.webp") as number,
  },
  passAndPlay: {
    wide: () => require("../../assets/images/room/passAndPlay_wide.webp") as number,
    mid: () => require("../../assets/images/room/passAndPlay_mid.webp") as number,
    tall: () => require("../../assets/images/room/passAndPlay_tall.webp") as number,
  },
};

function shapeOf({ width, height }: { width: number; height: number }): Shape {
  const off = (shape: Shape) => Math.abs(Math.log(width / height / SHAPES[shape]));
  return (Object.keys(SHAPES) as Shape[]).reduce((best, shape) => (off(shape) < off(best) ? shape : best));
}

/** Fetches the inside of these cards for this window, so the camera finds it drawn. */
export function warmInsides(modes: readonly HomeMode[], window: { width: number; height: number }): void {
  const shape = shapeOf(window);
  fetchPictures(modes.map((mode) => INSIDE[mode][shape]()));
}

/** The inside of a way to play's card, as large as the window: what every screen behind the menu stands in. */
export function Room({ mode }: { mode: HomeMode }) {
  const shape = shapeOf(useOrientedWindow());
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none" {...a11yHidden()}>
      <LinearGradient colors={RoomGround[mode]} style={StyleSheet.absoluteFill} />
      <Picture testID={`room-${mode}`} source={INSIDE[mode][shape]()} style={styles.inside} />
      <LinearGradient colors={CALM[mode]} locations={CALM_STOPS} style={styles.calm} />
    </View>
  );
}

/** The steps of the room are quiet behind the title row, as if the wall's own shade fell over them. */
const CALM = Object.fromEntries(
  (Object.keys(Menu.foot) as HomeMode[]).map((mode) => [mode, [Menu.foot[mode], withAlpha(Menu.foot[mode], 0.86), withAlpha(Menu.foot[mode], 0)]])
) as unknown as Record<HomeMode, readonly [string, string, string]>;
const CALM_STOPS = [0, 0.6, 1] as const;

const styles = StyleSheet.create({
  calm: { position: "absolute", left: 0, right: 0, top: 0, height: "22%" },
  inside: { position: "absolute", left: 0, top: 0, width: "100%", height: "100%" },
});
