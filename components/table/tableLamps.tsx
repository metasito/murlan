import { memo, useState } from "react";
import { Image, Platform, StyleSheet, View, type ViewStyle } from "react-native";
import Animated, { useAnimatedStyle } from "react-native-reanimated";
import { Asset } from "expo-asset";
import { boxStyle } from "@/components/boxStyle";
import type { FlyDirection } from "@/components/seatLayout";
import type { Rect, TableLayout } from "@/components/tableLayout";
import { a11yHidden } from "@/lib/a11y";
import { useOrientedWindow } from "@/lib/device/orientation";
import { faded, lightInSteps, ownLayer, underway } from "@/lib/motion";
import { useDecoded } from "@/lib/sharp";
import { mix } from "@/lib/timeline/easing";
import { Scrim } from "@/lib/theme";
import { RIM_ART, TABLE_ART } from "./clothRect";
import { burnOf, glintLight, glintRun, LAMP_SIDES, LOW_LAMP, restOf, rimAt, shadeOf } from "./lampLight";
import { levelsOf, type Lamps } from "./lamps";
import { GLINT_ART, LAMP_ART, type LampPiece } from "./tableArt";

const WEB = Platform.OS === "web";

/** A piece of the table's picture where it lies in the window, turned over for a lamp on the other side. */
function pieceAt({ x, y, w, h }: LampPiece, rim: Rect, over: boolean): Rect {
  const unit = rim.w / RIM_ART.rimW;
  return { x: rim.x + ((over ? TABLE_ART.w - x - w : x) - TABLE_ART.rimX) * unit, y: rim.y + (y - TABLE_ART.rimY) * unit, w: w * unit, h: h * unit };
}

/** `piece` cut at the window, whose picture lies evenly about its middle: the layer it changes on is then no larger than the screen. */
function inWindow({ x, y, w, h }: Rect, window: { width: number; height: number }, { art, over }: LampPiece): ViewStyle {
  const middle = x + w / 2;
  const half = Math.max(middle, window.width - middle);
  return {
    ...boxStyle({ x: middle - half, y: 0, w: 2 * half, h: window.height }),
    backgroundImage: `url("${Asset.fromModule(art()).uri}")`,
    backgroundPosition: `${half - w / 2}px ${y}px`,
    backgroundSize: `${w}px ${h}px`,
    backgroundRepeat: "no-repeat",
    ...(over && styles.over),
  } as ViewStyle;
}

/** The table under one low lamp that stays: of a table nobody plays at. */
export function LampShade({ side, rim }: { side: FlyDirection; rim: Rect }) {
  const { shade } = LAMP_ART[side];
  return (
    <>
      <Image source={shade.art()} resizeMode="stretch" fadeDuration={0} style={[styles.at, boxStyle(pieceAt(shade, rim, shade.over)), shade.over && styles.over]} {...a11yHidden()} />
      <View style={[StyleSheet.absoluteFill, styles.dark, { opacity: LOW_LAMP }]} />
    </>
  );
}

/** One seat's lamp: the shade it leaves over the rest of the table, and its light along the rim. */
function Lamp({ side, rim, at, lamps, testID }: { side: FlyDirection; rim: Rect; at: Rect; lamps: Lamps; testID?: string }) {
  const { shade, edges } = LAMP_ART[side];
  const falls = useAnimatedStyle(() => {
    const share = lightInSteps(shadeOf(side, levelsOf(lamps)));
    return { ...faded(share), ...ownLayer(underway(share)) };
  });
  const burns = useAnimatedStyle(() => faded(lightInSteps(burnOf(side, levelsOf(lamps)))));
  const piece = pieceAt(shade, rim, shade.over);
  const window = useOrientedWindow();
  const seen = WEB && inWindow(piece, window, shade);
  useDecoded(shade.art());
  useDecoded(edges[0].art());
  return (
    <>
      {WEB ? (
        <Animated.View style={[styles.at, seen, falls]} {...a11yHidden()} />
      ) : (
        <Animated.Image source={shade.art()} resizeMode="stretch" fadeDuration={0} style={[styles.at, boxStyle(piece), shade.over && styles.over, falls]} {...a11yHidden()} />
      )}
      <Animated.View testID={testID} style={[styles.at, boxStyle(at), burns]} {...a11yHidden()}>
        {edges.map((edge, i) => {
          const { x, y, w, h } = pieceAt(edge, rim, edge.over);
          return <Animated.Image key={i} source={edge.art()} resizeMode="stretch" fadeDuration={0} style={[styles.at, boxStyle({ x: x - at.x, y: y - at.y, w, h }), edge.over && styles.over]} />;
        })}
      </Animated.View>
    </>
  );
}

/** The light on its way along the rim, from the lamp going out to the one coming up. */
function Glint({ rim, lamps }: { rim: Rect; lamps: Lamps }) {
  const unit = rim.w / RIM_ART.rimW;
  const { w, h } = GLINT_ART;
  useDecoded(GLINT_ART.art());
  const runs = useAnimatedStyle(() => {
    const pass = lamps.pass.get();
    if (pass === null) return faded(0);
    const t = lamps[pass.to].get();
    const run = glintRun(pass.from, pass.to);
    const { x, y, turn } = rimAt(mix(run.from, run.to, t));
    return { ...faded(lightInSteps(glintLight(t))), transform: [{ translateX: x * unit }, { translateY: y * unit }, { rotate: `${turn}deg` }] };
  });
  return <Animated.Image testID="rim-glint" source={GLINT_ART.art()} resizeMode="stretch" fadeDuration={0} style={[styles.at, boxStyle({ x: rim.x - (w * unit) / 2, y: rim.y - (h * unit) / 2, w: w * unit, h: h * unit }), runs]} {...a11yHidden()} />;
}

/** The light on the table, which says whose turn it is: its lamps' pictures over the cloth's own, all there from the start and only faded. */
export const TableLamps = memo(function TableLamps({ rim, places, lamps, on }: { rim: Rect; places: TableLayout["turnLight"]; lamps: Lamps; on: FlyDirection | null }) {
  const [seat, setSeat] = useState<FlyDirection>(on ?? "top");
  if (on !== null && on !== "bottom" && on !== seat) setSeat(on);
  const lit = seat === "bottom" ? "top" : seat;
  const rests = useAnimatedStyle(() => faded(restOf(levelsOf(lamps))));
  return (
    <>
      <Animated.View style={[StyleSheet.absoluteFill, styles.dark, rests]} />
      {LAMP_SIDES.map((side) => (
        <Lamp key={side} side={side} rim={rim} at={places[side]} lamps={lamps} testID={side === "bottom" ? "hand-light" : side === lit ? "turn-light" : undefined} />
      ))}
      <Glint rim={rim} lamps={lamps} />
    </>
  );
});

const styles = StyleSheet.create({ at: { position: "absolute" }, over: { transform: [{ scaleX: -1 }] }, dark: { backgroundColor: Scrim.solid } });
