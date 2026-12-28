import { Image, StyleSheet, View } from "react-native";
import { useOrientedWindow } from "@/lib/device/orientation";
import { TABLE, type ProofProps } from "./model";
import { ProofSurface } from "./Surface";
import { ProofViews } from "./Views";

export { ScreenPace } from "./Pace";

/** The proof's table: a still picture, and over it the cards and shades drawn `way`. */
export function ProofStage({ way, scene }: Pick<ProofProps, "way" | "scene">) {
  const { width: w, height: h } = useOrientedWindow();
  const Drawn = way === "views" ? ProofViews : ProofSurface;
  return (
    <View style={[StyleSheet.absoluteFill, { backgroundColor: "black" }]}>
      <Image source={TABLE} resizeMode="cover" fadeDuration={0} style={StyleSheet.absoluteFill} />
      <Drawn key={`${way}-${scene}`} way={way} scene={scene} w={w} h={h} />
    </View>
  );
}
