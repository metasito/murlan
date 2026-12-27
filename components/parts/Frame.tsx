import React, { type ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import { Picture } from "@/components/parts/Picture";
import { Gradient } from "@/components/parts/Gradient";
import { drawnFrom, inTwo } from "@/lib/sharp";
import { absoluteBox } from "@/components/boxStyle";

/** Everything here in frame widths, from the frame's top left corner. */
export const FRAME_TALL = 1.4;
/** What a frame as high as its page leaves under itself: its shadow falls further than the name does. */
export const SHADE_H = 68;
/** How far that shadow falls, in frame widths. */
export const SHADE_FALL = 0.367;
const LARGE = 184;
/** How wide a large frame is where there is this room, and `under` it something this tall. */
export const frameWidth = ({ w, h }: { w: number; h: number }, under = 0) => Math.min(LARGE, w, (h - under) / FRAME_TALL);
const METAL = { x: -0.04, y: -0.04, w: 1.08, h: 1.48 };
const SHADE = { x: -0.212, y: -0.2268, w: 1.484, h: 1.9936 };
const CORNER = 0.092;
/** The metal's thickness, and the corner of the window it leaves. */
export const FRAME_WINDOW = { inset: 0.045, corner: 0.052 };
const SHADE_OPACITY = 0.8;
/** Of the openings behind one another, so that the colour they are drawn over stays a colour. */
const DEPTH_OPACITY = 0.72;

const METAL_PICTURE = inTwo(420, () => require("../../assets/images/room/frame.webp") as number, () => require("../../assets/images/room/large/frame.webp") as number);
const DEPTH_PICTURE = inTwo(150, () => require("../../assets/images/room/depth.webp") as number, () => require("../../assets/images/room/large/depth.webp") as number);
const SHADE_PICTURE = inTwo(360, () => require("../../assets/images/home/shadow.webp") as number, () => require("../../assets/images/home/large/shadow.webp") as number);

/** What a frame `w` wide is drawn from, to fetch before one is shown. */
export const framePictures = (w: number, density: number): number[] => [...drawnFrom(METAL_PICTURE(), METAL.w * w, density), ...drawnFrom(DEPTH_PICTURE(), w, density), ...drawnFrom(SHADE_PICTURE(), SHADE.w * w, density)];

/**
 * The enamel frame of the menu's cards, `w` wide, round openings that go away from the eye in `lit`'s
 * colour. What it is given stands in front of the metal and may rise out of it.
 */
export function Frame({ w, lit, children }: { w: number; lit: readonly [string, string]; children?: ReactNode }) {
  const inner = w * (1 - 2 * FRAME_WINDOW.inset);
  return (
    <View style={{ width: w, height: w * FRAME_TALL }}>
      <Picture source={SHADE_PICTURE()} style={[absoluteBox(SHADE, w), styles.shade]} />
      <Gradient
        colors={lit}
        style={{
          position: "absolute",
          left: w * FRAME_WINDOW.inset,
          top: w * FRAME_WINDOW.inset,
          width: inner,
          height: w * (FRAME_TALL - 2 * FRAME_WINDOW.inset),
          borderRadius: w * FRAME_WINDOW.corner,
        }}
      />
      <Picture source={DEPTH_PICTURE()} style={[styles.depth, { borderRadius: w * CORNER, width: w, height: w * FRAME_TALL }]} />
      <Picture source={METAL_PICTURE()} style={absoluteBox(METAL, w)} />
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  shade: { opacity: SHADE_OPACITY },
  depth: { position: "absolute", left: 0, top: 0, opacity: DEPTH_OPACITY },
});
