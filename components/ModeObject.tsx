import { Platform } from "react-native";
import React from "react";
import { Picture } from "@/components/parts/Picture";
import type { HomeMode } from "@/components/homeMenuModel";
import { inTwo } from "@/lib/sharp";
import { a11yHidden } from "@/lib/a11y";

/** The thing each way to play is known by. */
export const MODE_OBJECT: Record<HomeMode, () => number> = {
  online: inTwo(475, () => require("../assets/images/home/object_online.webp") as number, Platform.OS === "web" ? () => require("../assets/images/home/large/object_online.webp") as number : null),
  friends: inTwo(550, () => require("../assets/images/home/object_friends.webp") as number, Platform.OS === "web" ? () => require("../assets/images/home/large/object_friends.webp") as number : null),
  offline: inTwo(543, () => require("../assets/images/home/object_bots.webp") as number, Platform.OS === "web" ? () => require("../assets/images/home/large/object_bots.webp") as number : null),
  passAndPlay: inTwo(426, () => require("../assets/images/home/object_passAndPlay.webp") as number, Platform.OS === "web" ? () => require("../assets/images/home/large/object_passAndPlay.webp") as number : null),
};

/** Where that thing stands on its card, in card widths from the card's top left corner, and its size on the front one. */
export const OBJECT_ON_CARD: Record<HomeMode, { box: readonly [x: number, y: number, w: number, h: number]; size: number }> = {
  online: { box: [-0.0114, 0.1743, 1.0343, 0.95], size: 0.82 },
  friends: { box: [-0.0986, 0.02, 1.1971, 1.2971], size: 0.69 },
  offline: { box: [-0.0843, -0.1071, 1.1829, 1.6214], size: 0.725 },
  passAndPlay: { box: [0.0243, 0.1314, 0.9286, 1.0914], size: 0.82 },
};

/** That thing, small, beside the title of a screen it leads to. */
export function ModeObject({ mode, size }: { mode: HomeMode; size: number }) {
  return <Picture source={MODE_OBJECT[mode]()} resizeMode="contain" style={{ width: size, height: size }} {...a11yHidden()} />;
}
