import React, { type ReactNode } from "react";
import { Image, StyleSheet, View } from "react-native";
import Animated, { useAnimatedStyle, type SharedValue } from "react-native-reanimated";
import type { HomeMode } from "@/components/homeMenuModel";
import { Gradient } from "@/components/parts/Gradient";
import { Room } from "@/components/parts/Room";
import { roomCloth } from "@/components/parts/roomCloth";
import { boxStyle } from "@/components/boxStyle";
import { REST_SHADE } from "@/components/table/lampLight";
import { useTablePicture } from "@/components/table/tablePicture";
import { PIECES, pieceBox, pieceOnto, sheetAt, sheetOf, tableLit, tableSheet, wallDown, wallOnto, wallPose, type Piece, type Sheet } from "@/components/table/wallModel";
import type { Rect } from "@/components/tableLayout";
import { a11yHidden } from "@/lib/a11y";
import { useOrientedWindow } from "@/lib/device/orientation";
import { ownLayer, underway } from "@/lib/motion";
import { onePlane } from "@/lib/onePlane";
import { Menu, Scrim, TablePlain, withAlpha } from "@/lib/theme";

interface Plane {
  gone: SharedValue<number>;
  wall: Sheet;
  table: Sheet;
  height: number;
}

/** The far end of the floor going out of the light, where the picture of it ends. */
function Dark({ colour, plane: { gone, height } }: { colour: string; plane: Plane }) {
  const lies = useAnimatedStyle(() => ({ opacity: wallPose(wallDown(gone.value), height).shade }));
  return (
    <Animated.View style={[StyleSheet.absoluteFill, lies]}>
      <Gradient colors={[colour, withAlpha(colour, 0)]} style={styles.far} />
    </Animated.View>
  );
}

function Slice({ piece, picture, plane: { gone, wall, table, height }, children }: { piece: Piece; picture: ReturnType<typeof useTablePicture>; plane: Plane; children?: ReactNode }) {
  const box = pieceBox(piece, table);
  const { at, source } = picture;
  const lies = useAnimatedStyle(() => ({ transform: pieceOnto(piece, table, sheetAt(wallDown(gone.value), wall, table, height)), ...ownLayer(underway(gone.value)) }));
  return (
    <Animated.View style={[styles.about, boxStyle(box), piece !== "floor" && styles.clip, lies]}>
      <View style={[styles.at, { left: at.left - box.x, top: at.top - box.y, width: at.width, height: at.height }]}>
        {piece === "floor" && <View style={[styles.wide, { backgroundColor: TablePlain[picture.id].room }]} />}
        <Image source={source} resizeMode="stretch" fadeDuration={0} style={[styles.at, { left: 0, top: 0, width: at.width, height: at.height }]} />
        <View style={[styles.wide, styles.shade]} />
        {children}
      </View>
    </Animated.View>
  );
}

/**
 * The wall of the room of `mode` going down into the table that stands under this, and up again: `gone` is the share of the way down.
 * Lying there it is the table's own picture where that is, and clears for it.
 */
export function Wall({ mode, rim, gone, onDrawn }: { mode: HomeMode; rim: Rect; gone: SharedValue<number>; /** The table's picture is there. */ onDrawn?: () => void }) {
  const window = useOrientedWindow();
  const { height } = window;
  const picture = useTablePicture(rim);
  const plane: Plane = { gone, wall: sheetOf(roomCloth(window)), table: tableSheet(rim), height };
  const { wall, table } = plane;
  const dark = Menu.foot[mode];

  const clears = useAnimatedStyle(() => ({ opacity: 1 - tableLit(gone.value) }));
  const tips = useAnimatedStyle(() => {
    const { perspective, lean } = wallPose(wallDown(gone.value), height);
    return { transform: onePlane([{ perspective }, { rotateX: `${lean}deg` }]), ...ownLayer(underway(gone.value)) };
  });
  const comes = useAnimatedStyle(() => ({ opacity: wallPose(wallDown(gone.value), height).floor }));
  const goes = useAnimatedStyle(() => {
    const k = wallDown(gone.value);
    return { opacity: wallPose(k, height).wall, transform: wallOnto(wall, sheetAt(k, wall, table, height)), ...ownLayer(underway(gone.value)) };
  });
  return (
    <Animated.View testID="wall" pointerEvents="none" {...a11yHidden()} style={[StyleSheet.absoluteFill, styles.clip, { backgroundColor: dark }, clears]}>
      <Animated.View style={[styles.at, { left: 0, top: 0, width: window.width, height }, tips]}>
        <Animated.View style={[StyleSheet.absoluteFill, comes]}>
          {PIECES.map((piece) => (
            <Slice key={piece} piece={piece} picture={picture} plane={plane}>
              {piece === "floor" && <Dark colour={dark} plane={plane} />}
            </Slice>
          ))}
          <Image source={picture.source} onLoad={onDrawn} resizeMode="stretch" fadeDuration={0} style={styles.told} />
        </Animated.View>
        <Animated.View style={[StyleSheet.absoluteFill, styles.about, goes]}>
          <Room mode={mode} />
        </Animated.View>
      </Animated.View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  at: { position: "absolute" },
  about: { position: "absolute", transformOrigin: "0% 0%" },
  /** The floor goes on where its picture ends to the sides. */
  wide: { position: "absolute", left: "-40%", right: "-40%", top: 0, bottom: 0 },
  /** The table's own with no lamp lit, which it lies down into. */
  shade: { backgroundColor: Scrim.solid, opacity: REST_SHADE },
  far: { position: "absolute", left: "-41%", right: "-41%", top: -2, height: "16%" },
  clip: { overflow: "hidden" },
  told: { position: "absolute", width: 1, height: 1, opacity: 0 },
});
