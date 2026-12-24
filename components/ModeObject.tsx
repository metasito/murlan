import React from "react";
import { Image, type ImageSourcePropType } from "react-native";
import type { HomeMode } from "@/components/homeMenuModel";
import { a11yHidden } from "@/lib/a11y";

/** The thing each way to play is known by. */
export const MODE_OBJECT: Record<HomeMode, () => ImageSourcePropType> = {
  online: () => require("../assets/images/home/object_online.webp") as number,
  friends: () => require("../assets/images/home/object_friends.webp") as number,
  offline: () => require("../assets/images/home/object_bots.webp") as number,
  passAndPlay: () => require("../assets/images/home/object_passAndPlay.webp") as number,
};

/** That thing, small, beside the title of a screen it leads to. */
export function ModeObject({ mode, size }: { mode: HomeMode; size: number }) {
  return <Image source={MODE_OBJECT[mode]()} resizeMode="contain" fadeDuration={0} style={{ width: size, height: size }} {...a11yHidden()} />;
}
