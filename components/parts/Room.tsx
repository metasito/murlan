import React from "react";
import { StyleSheet, View } from "react-native";
import { Picture } from "@/components/parts/Picture";
import { roomCloth, roomShape, type RoomShape } from "@/components/parts/roomCloth";
import { Gradient } from "@/components/parts/Gradient";
import type { HomeMode } from "@/components/homeMenuModel";
import { a11yHidden } from "@/lib/a11y";
import { useOrientedWindow } from "@/lib/device/orientation";
import { fetchPictures } from "@/lib/pictures";
import { inTwo } from "@/lib/sharp";
import { Menu, RoomGround, withAlpha } from "@/lib/theme";

const INSIDE: Record<HomeMode, Record<RoomShape, () => number>> = {
  online: {
    wide: inTwo(2532, () => require("../../assets/images/room/online_wide.webp") as number, () => require("../../assets/images/room/large/online_wide.webp") as number),
    mid: inTwo(1950, () => require("../../assets/images/room/online_mid.webp") as number, () => require("../../assets/images/room/large/online_mid.webp") as number),
    tall: inTwo(1170, () => require("../../assets/images/room/online_tall.webp") as number, () => require("../../assets/images/room/large/online_tall.webp") as number),
  },
  friends: {
    wide: inTwo(2532, () => require("../../assets/images/room/friends_wide.webp") as number, () => require("../../assets/images/room/large/friends_wide.webp") as number),
    mid: inTwo(1950, () => require("../../assets/images/room/friends_mid.webp") as number, () => require("../../assets/images/room/large/friends_mid.webp") as number),
    tall: inTwo(1170, () => require("../../assets/images/room/friends_tall.webp") as number, () => require("../../assets/images/room/large/friends_tall.webp") as number),
  },
  offline: {
    wide: inTwo(2532, () => require("../../assets/images/room/bots_wide.webp") as number, () => require("../../assets/images/room/large/bots_wide.webp") as number),
    mid: inTwo(1950, () => require("../../assets/images/room/bots_mid.webp") as number, () => require("../../assets/images/room/large/bots_mid.webp") as number),
    tall: inTwo(1170, () => require("../../assets/images/room/bots_tall.webp") as number, () => require("../../assets/images/room/large/bots_tall.webp") as number),
  },
  passAndPlay: {
    wide: inTwo(2532, () => require("../../assets/images/room/passAndPlay_wide.webp") as number, () => require("../../assets/images/room/large/passAndPlay_wide.webp") as number),
    mid: inTwo(1950, () => require("../../assets/images/room/passAndPlay_mid.webp") as number, () => require("../../assets/images/room/large/passAndPlay_mid.webp") as number),
    tall: inTwo(1170, () => require("../../assets/images/room/passAndPlay_tall.webp") as number, () => require("../../assets/images/room/large/passAndPlay_tall.webp") as number),
  },
};

export const insidePicture = (mode: HomeMode, window: { width: number; height: number }) => INSIDE[mode][roomShape(window)]();

/** Fetches the inside of these cards for this window, so the camera finds it drawn. */
export function warmInsides(modes: readonly HomeMode[], window: { width: number; height: number }): void {
  fetchPictures(modes.map((mode) => insidePicture(mode, window)));
}

/** The inside of a way to play's card, as large as the window: what every screen behind the menu stands in. */
export function Room({ mode }: { mode: HomeMode }) {
  const window = useOrientedWindow();
  const shape = roomShape(window);
  const cloth = roomCloth(window).y / window.height;
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none" {...a11yHidden()}>
      <Gradient colors={RoomGround[mode]} style={StyleSheet.absoluteFill} />
      <Picture testID={`room-${mode}`} source={INSIDE[mode][shape]()} w={window.width} style={styles.inside} />
      <Gradient colors={CALM[mode]} locations={[0, cloth * CALM_FROM, cloth]} style={StyleSheet.absoluteFill} />
    </View>
  );
}

/** The steps of the room are quiet behind the title row, as if the wall's own shade fell over them; the cloth is left as it is. */
const CALM = Object.fromEntries(
  (Object.keys(Menu.foot) as HomeMode[]).map((mode) => [mode, [Menu.foot[mode], withAlpha(Menu.foot[mode], 0.86), withAlpha(Menu.foot[mode], Menu.dimmed[mode])]])
) as unknown as Record<HomeMode, readonly [string, string, string]>;
/** From where down to the cloth that shade gives way, in shares of the way. */
const CALM_FROM = 0.62;

const styles = StyleSheet.create({
  inside: { position: "absolute", left: 0, top: 0, width: "100%", height: "100%" },
});
