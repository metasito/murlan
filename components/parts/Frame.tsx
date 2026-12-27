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

/** The metal's picture in its own pixels, and how much of each end of it a corner takes. */
const METAL_PX = { w: 840, h: 1152, corner: 110 };
/** One piece reaches this far under the next, so that no line of the room is seen between them. */
const UNDER = 0.5;
type Edge = "left" | "right" | "top" | "bottom";
const WHOLE = [0, 1] as const;

/** One stretch of the rim along one axis: where it lies, and which of the picture's pixels it shows. */
const stretches = (long: number, px: number, k: number, first: boolean, last: boolean, [starts, ends]: readonly [number, number] = WHOLE) => {
  const corner = METAL_PX.corner * k;
  const [from, to] = [first ? corner : 0, last ? long - corner : long];
  const side = px - 2 * METAL_PX.corner;
  return {
    ends: [...(first ? [{ at: 0, long: corner, px: 0, of: METAL_PX.corner }] : []), ...(last ? [{ at: long - corner, long: corner, px: px - METAL_PX.corner, of: METAL_PX.corner }] : [])],
    middle: { at: from - UNDER, long: to - from + 2 * UNDER, px: METAL_PX.corner + starts * side, of: (ends - starts) * side },
  };
};

/** The same metal round a box of any shape, as thick as on a frame `of` wide: its corners as they are, its sides drawn out. `open` is the side it has none on, and `part` which stretch of the sides that run into it this one draws, so that the light on two halves goes on from one to the other. */
export function Rim({ w, h, of, open, part }: { w: number; h: number; of: number; open?: Edge; part?: readonly [number, number] }) {
  const k = (METAL.w * of) / METAL_PX.w;
  const lies = open === "left" || open === "right";
  const out = (edge: Edge) => (open === edge ? 0 : -METAL.x * of);
  const across = stretches(w + out("left") + out("right"), METAL_PX.w, k, open !== "left", open !== "right", lies ? part : undefined);
  const down = stretches(h + out("top") + out("bottom"), METAL_PX.h, k, open !== "top", open !== "bottom", lies ? undefined : part);
  const pieces = [
    ...across.ends.map((x) => [x, down.middle] as const),
    ...down.ends.map((y) => [across.middle, y] as const),
    ...across.ends.flatMap((x) => down.ends.map((y) => [x, y] as const)),
  ];
  return (
    <View pointerEvents="none" style={{ position: "absolute", left: -out("left"), top: -out("top") }}>
      {pieces.map(([x, y]) => {
        const [kx, ky] = [x.long / x.of, y.long / y.of];
        return (
          <View key={`${x.px}-${y.px}`} style={[styles.piece, { left: x.at, top: y.at, width: x.long, height: y.long }]}>
            <Picture source={METAL_PICTURE()} w={METAL.w * of} style={{ position: "absolute", left: -x.px * kx, top: -y.px * ky, width: METAL_PX.w * kx, height: METAL_PX.h * ky }} />
          </View>
        );
      })}
    </View>
  );
}

/** How far along the straight of a rim so `long` a point stands, for `Rim`'s `part`. */
export function alongRim(at: number, long: number, of: number): number {
  const corner = (METAL_PX.corner * METAL.w * of) / METAL_PX.w;
  return (at - METAL.x * of - corner) / (long - 2 * METAL.x * of - 2 * corner);
}

/** What a frame's openings are drawn over their colour with, for a box of any shape. */
export function Depth({ w, h }: { w: number; h: number }) {
  return <Picture source={DEPTH_PICTURE()} style={[styles.depth, { width: w, height: h }]} />;
}

/** The shadow under a box of any shape, as far out as under a frame `of` wide. */
export function Shade({ w, h, of }: { w: number; h: number; of: number }) {
  const [x, y] = [-SHADE.x * of, -SHADE.y * of];
  return <Picture source={SHADE_PICTURE()} style={[styles.shade, { position: "absolute", left: -x, top: -y, width: w + (SHADE.w - 1) * of, height: h + (SHADE.h - FRAME_TALL) * of }]} />;
}

const styles = StyleSheet.create({
  piece: { position: "absolute", overflow: "hidden" },
  shade: { opacity: SHADE_OPACITY },
  depth: { position: "absolute", left: 0, top: 0, opacity: DEPTH_OPACITY },
});
