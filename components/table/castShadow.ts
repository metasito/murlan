import { StyleSheet } from "react-native";
import { evenly } from "@/lib/evenly";
import { Layer } from "@/lib/theme";

/** The shadow a card throws while it is off the cloth, in shares of its height at the top of a plain throw. */
const CAST = { x: 0.05, y: 0.16, grow: 0.06, opacity: 0.28 };
const BLUR = 16;
const COLOR = "rgba(0,0,0,0.8)";

/** Where that shadow lies under a card `w` by `h`, `up` as high as the top of a plain throw. */
export function castPose(up: number, w: number, h: number) {
  "worklet";
  return {
    opacity: CAST.opacity * Math.min(1, up),
    transform: [{ translateX: CAST.x * w * up }, { translateY: CAST.y * h * up }, ...evenly(1 + CAST.grow * up)],
  };
}

export const castBox = (radius: number, scale: number) => ({ borderRadius: radius, boxShadow: `0px 0px ${BLUR * scale}px ${COLOR}` });

export const castStyles = StyleSheet.create({
  cast: { ...StyleSheet.absoluteFill, zIndex: Layer.felt, backgroundColor: COLOR },
});
