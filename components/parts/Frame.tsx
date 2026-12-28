import React, { type ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import { FRAME_CORNER, FRAME_METAL, FRAME_SHADE, FRAME_SHADE_OPACITY, FRAME_TALL, FRAME_WINDOW } from "@/components/parts/frameModel";
import { Picture } from "@/components/parts/Picture";
import { Gradient } from "@/components/parts/Gradient";
import { drawnFrom, inTwo, useDensity } from "@/lib/sharp";
import { absoluteBox } from "@/components/boxStyle";

export { FRAME_TALL, FRAME_WINDOW };
/** What a frame as high as its page leaves under itself: its shadow falls further than the name does. */
export const SHADE_H = 68;
/** How far that shadow falls, in frame widths. */
export const SHADE_FALL = 0.367;
const LARGE = 184;
/** How wide a large frame is where there is this room, and `under` it something this tall. */
export const frameWidth = ({ w, h }: { w: number; h: number }, under = 0) => Math.min(LARGE, w, (h - under) / FRAME_TALL);
/** Of the openings behind one another, so that the colour they are drawn over stays a colour. */
const DEPTH_OPACITY = 0.72;

const METAL_PICTURE = inTwo(420, () => require("../../assets/images/room/frame.webp") as number, () => require("../../assets/images/room/large/frame.webp") as number);
const DEPTH_PICTURE = inTwo(150, () => require("../../assets/images/room/depth.webp") as number, () => require("../../assets/images/room/large/depth.webp") as number);
const SHADE_PICTURE = inTwo(360, () => require("../../assets/images/home/shadow.webp") as number, () => require("../../assets/images/home/large/shadow.webp") as number);

/** What a frame `w` wide is drawn from, to fetch before one is shown. */
export const framePictures = (w: number, density: number): number[] => [...drawnFrom(METAL_PICTURE(), FRAME_METAL.w * w, density), ...drawnFrom(DEPTH_PICTURE(), w, density), ...drawnFrom(SHADE_PICTURE(), FRAME_SHADE.w * w, density)];

/**
 * The enamel frame of the menu's cards, `w` wide, round openings that go away from the eye in `lit`'s
 * colour. What it is given stands in front of the metal and may rise out of it.
 */
export function Frame({ w, lit, children }: { w: number; lit: readonly [string, string]; children?: ReactNode }) {
  const inner = w * (1 - 2 * FRAME_WINDOW.inset);
  return (
    <View style={{ width: w, height: w * FRAME_TALL }}>
      <Picture source={SHADE_PICTURE()} style={[absoluteBox(FRAME_SHADE, w), styles.shade]} />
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
      <Picture source={DEPTH_PICTURE()} style={[styles.depth, { borderRadius: w * FRAME_CORNER, width: w, height: w * FRAME_TALL }]} />
      <Picture source={METAL_PICTURE()} style={absoluteBox(FRAME_METAL, w)} />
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

/** The widest frame the metal has a pixel for each of the screen's on. */
export const frameMost = (density: number): number => METAL_PX.w / (FRAME_METAL.w * density);

/** Where along one axis a piece of the rim lies, and where the picture it is cut from does, at how many points a pixel. */
interface Cut {
  at: number;
  long: number;
  from: number;
  k: number;
  back?: boolean;
}

/**
 * One side of the rim: its corners as they are, and its straight in as many lengths of the picture's own as leave each of
 * its pixels no more than one of the screen's, every other one turned about so that the light runs on over the joint.
 */
function cuts(long: number, px: number, k: number, density: number, first: boolean, last: boolean, [starts, ends]: readonly [number, number] = WHOLE) {
  const corner = METAL_PX.corner * k;
  const [from, to] = [first ? corner : 0, last ? long - corner : long];
  const side = px - 2 * METAL_PX.corner;
  const whole = (to - from) / (ends - starts);
  const pairs = Math.max(0, Math.ceil((whole * density / side - 1) / 2 - 1e-6));
  const each = whole / (2 * pairs + 1);
  const corners: Cut[] = [...(first ? [{ at: 0, long: corner, from: 0, k }] : []), ...(last ? [{ at: long - corner, long: corner, from: long - px * k, k }] : [])];
  const straight = Array.from({ length: 2 * pairs + 1 }, (_, i): Cut => {
    const begins = from - starts * whole + i * each;
    const [a, b] = [Math.max(from, begins), Math.min(to, begins + each)];
    return { at: a - UNDER, long: b - a + 2 * UNDER, from: begins - (METAL_PX.corner * each) / side, k: each / side, back: i % 2 === 1 };
  }).filter((cut) => cut.long > 2 * UNDER);
  return { corners, straight };
}

/** The same metal round a box of any shape, as thick as on a frame `of` wide. `open` is the side it has none on, and `part` which stretch of the sides that run into it this one draws, so that the light on two halves goes on from one to the other. */
export function Rim({ w, h, of, open, part }: { w: number; h: number; of: number; open?: Edge; part?: readonly [number, number] }) {
  const density = useDensity();
  const k = (FRAME_METAL.w * of) / METAL_PX.w;
  const lies = open === "left" || open === "right";
  const out = (edge: Edge) => (open === edge ? 0 : -FRAME_METAL.x * of);
  const across = cuts(w + out("left") + out("right"), METAL_PX.w, k, density, open !== "left", open !== "right", lies ? part : undefined);
  const down = cuts(h + out("top") + out("bottom"), METAL_PX.h, k, density, open !== "top", open !== "bottom", lies ? undefined : part);
  const pieces = [
    ...across.corners.flatMap((x) => down.straight.map((y) => [x, y] as const)),
    ...down.corners.flatMap((y) => across.straight.map((x) => [x, y] as const)),
    ...across.corners.flatMap((x) => down.corners.map((y) => [x, y] as const)),
  ];
  return (
    <View pointerEvents="none" style={{ position: "absolute", left: -out("left"), top: -out("top") }}>
      {pieces.map(([x, y], i) => (
        <View key={i} style={[styles.piece, { left: x.at, top: y.at, width: x.long, height: y.long }]}>
          <Picture
            source={METAL_PICTURE()}
            w={FRAME_METAL.w * of}
            style={{ position: "absolute", left: x.from - x.at, top: y.from - y.at, width: METAL_PX.w * x.k, height: METAL_PX.h * y.k, transform: [{ scaleX: x.back ? -1 : 1 }, { scaleY: y.back ? -1 : 1 }] }}
          />
        </View>
      ))}
    </View>
  );
}

/** How far along the straight of a rim so `long` a point stands, for `Rim`'s `part`. */
export function alongRim(at: number, long: number, of: number): number {
  const corner = (METAL_PX.corner * FRAME_METAL.w * of) / METAL_PX.w;
  return (at - FRAME_METAL.x * of - corner) / (long - 2 * FRAME_METAL.x * of - 2 * corner);
}

/** The openings of the picture a frame has, in its widths: how far each lies in from the last, its corner, and how dark it is round it. */
const OPENINGS = [
  { inset: 0.057, corner: 0.1, dark: 0.51 },
  { inset: 0.082, corner: 0.09, dark: 0.68 },
  { inset: 0.085, corner: 0.083, dark: 0.7 },
] as const;
const OPENING_LINE = { w: 0.006, ink: "rgba(255,255,255,0.09)" };

/** The same openings in a box of any shape and size, drawn and not a picture of them. */
export function Depth({ w, h }: { w: number; h: number }) {
  return (
    <View style={[styles.openings, { width: w, height: h }]}>
      {OPENINGS.reduceRight<ReactNode>(
        (within, { inset, corner, dark }) => (
          // Two boxes: React Native on iOS recycles a view that both clips and has a shadow or an outline with its children's box still in it, and crashes on the next (react-native#60140).
          <View style={{ position: "absolute", left: inset * w, right: inset * w, top: inset * w, bottom: inset * w, borderRadius: corner * w, boxShadow: `0px 0px 0px ${OPENING_LINE.w * w}px ${OPENING_LINE.ink}, 0px 0px 0px ${w}px rgba(0,0,0,${dark})` }}>
            {within && <View style={[StyleSheet.absoluteFill, { borderRadius: corner * w, overflow: "hidden" }]}>{within}</View>}
          </View>
        ),
        null
      )}
    </View>
  );
}

/** The shadow in that picture, in frame widths: how much narrower than its box, how far off, and how soft. */
const CAST = { in: 0.044, x: 0.03, y: 0.069, blur: 0.206 };

/** The same shadow under a box of any shape. */
export function Shade({ of }: { of: number }) {
  return <View style={[styles.cast, { left: CAST.in * of, right: CAST.in * of, borderRadius: FRAME_CORNER * of, boxShadow: `${CAST.x * of}px ${CAST.y * of}px ${CAST.blur * of}px rgba(0,0,0,${FRAME_SHADE_OPACITY})` }]} />;
}

const styles = StyleSheet.create({
  openings: { position: "absolute", left: 0, top: 0, opacity: DEPTH_OPACITY, overflow: "hidden" },
  cast: { position: "absolute", top: 0, bottom: 0 },
  piece: { position: "absolute", overflow: "hidden" },
  shade: { opacity: FRAME_SHADE_OPACITY },
  depth: { position: "absolute", left: 0, top: 0, opacity: DEPTH_OPACITY },
});
