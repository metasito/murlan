import React, { useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { StyleSheet, View, type ViewStyle } from "react-native";
import Animated from "react-native-reanimated";
import { usePrefersReducedMotion } from "@/lib/accessibility";
import { e2eMeasure } from "@/lib/e2eConfig";
import { CardGloss } from "@/lib/theme";
import { a11yHidden } from "@/lib/a11y";
import { ambient, ambientSteps } from "@/lib/motion";
import { CARD_BACK_H, CARD_BACK_W, cardRadius } from "@/components/cardFaceModel";
import type { ArcCard } from "@/components/tableArc";
import { bandBox } from "./cardGloss";
import { designRect, TABLE_AT_REST, type DrawnCard, type Felt } from "./cardRects";
import { fadeA, spotPose, spotSlide, streakPose, type Placed, type StreakEnd } from "./fanTrack";
import { SPOT_STOPS, STREAK_STOPS } from "./glossStops";
import type { GlossTracks } from "./glossTrackStore";
import { SWAY, type Lamp } from "./lampRig";
import { endLamp, endTrack, endWeight, type EndTrack, type Shown } from "./restEnds";
import { sameGloss } from "./sameGloss";
import { useAmbientTrack } from "./useAmbientTrack";

interface Props {
  tracks: GlossTracks;
  /** The felt, and the backs as drawn: where each stands in design points is what the gloss is posed from. */
  felt: Felt;
  drawn: readonly DrawnCard[];
  cards: readonly ArcCard[];
  /** The fan's box, and the scale of its backs. */
  box: { w: number; h: number };
  backScale: number;
  /** The fan's tilt, which the gloss shares so that it lies on the backs. */
  tilt: ViewStyle;
  /** Told when the gloss is drawn and still, and when it is not (it is gone, or the lamp moves): the backs draw their own then. */
  onCover: (covered: boolean) => void;
}

/** The one track every fan plays, by the lamp the store took. */
const tracksOf = new WeakMap<Lamp, EndTrack>();
function trackOf(taken: Lamp): EndTrack {
  let track = tracksOf.get(taken);
  if (!track) tracksOf.set(taken, (track = e2eMeasure("gloss-bake", () => endTrack(taken.ph, taken.t, ambientSteps))));
  return track;
}

/**
 * The lamp's gloss over one opponent's fan at rest, drawn once for the fan instead of once per back: a back with
 * a running animation of its own is a layer of its own under the fan's tilt, and each such layer is resampled
 * soft. The streak is two static pictures of the fan, one per extreme of the sway, whose opacities cross on one
 * shared track, each back in its own frame and occluded by the backs over it; the spot is one blob that slides on
 * a translate track under a static mask of the backs' silhouettes. A glide, a kick or a dim is drawn by the backs
 * themselves (`GlossTracks.live`): the fan's gloss is made transparent meanwhile, never stopped, so its tracks
 * stay where the rig's lamp is when it returns.
 */
export const FanGloss = React.memo(function FanGloss({ tracks, felt, drawn, cards, box, backScale, tilt, onCover }: Props) {
  const s = felt.s;
  const placed = useMemo(() => drawn.map((card) => designRect(card, felt, TABLE_AT_REST)), [drawn, felt]);
  const { w: boxW, h: boxH } = box;
  const w = CARD_BACK_W(backScale);
  const h = CARD_BACK_H(backScale);
  const taken = useSyncExternalStore(tracks.subscribe, tracks.get);
  const live = useSyncExternalStore(tracks.subscribe, tracks.live);
  const reduceMotion = usePrefersReducedMotion();
  const [gaveUp, setGaveUp] = useState(false);
  // Baked where the lamp rests, as the felt's end B is: from the lamp as the store took it at the settle, or when a track ran out.
  const baked = useMemo(() => ({ track: trackOf(taken), ends: [endLamp(taken, -SWAY), endLamp(taken, SWAY)] as const, centre: endLamp(taken, 0) }), [taken]);
  const { track } = baked;
  const shapes = useMemo(() => silhouettes(cards, boxW, w, h), [cards, boxW, w, h]);
  const streaks = useMemo(() => placed.map((p) => streakPose(baked.ends, p, { w: w / s, h: h / s })), [baked, placed, w, h, s]);
  const frame = useMemo(() => ({ w: Math.ceil(boxW + 2 * w), h: Math.ceil(boxH + 2 * w) }), [boxW, boxH, w]);
  const pictures = useMemo(() => [0, 1].map((end) => pictureOf(streakXml(end, shapes, cards, streaks, s, w, h, boxW, boxH, frame))), [shapes, cards, streaks, s, w, h, boxW, boxH, frame]);
  const spot = useMemo(() => spotOf(baked, placed, cards, shapes, s, w, h), [baked, placed, cards, shapes, s, w, h]);
  const motion = useMemo(
    () => (reduceMotion ? [] : [fadeA(track), track.keyframes, spotSlide(track, spot.slide, s, spot.rot)].map((keyframes) => ambient({ keyframes, duration: track.duration }))),
    [reduceMotion, track, s, spot]
  );
  // Motionless, the lamp is at the centre: the ends cross half and half and the spot stands.
  const lean = reduceMotion ? endWeight(0) : endWeight(track.sway[0]!);
  const fadeANode = useRef<NodeRef>(null);
  const fadeBNode = useRef<NodeRef>(null);
  const spotNode = useRef<NodeRef>(null);

  useLayoutEffect(() => {
    onCover(!live && !gaveUp);
    return () => onCover(false);
  }, [live, gaveUp, onCover]);

  const nodes = [fadeANode, fadeBNode, spotNode];
  useAmbientTrack(
    () => nodes.map((n) => n.current as unknown as Element | null).filter((e): e is Element => !!e),
    reduceMotion || gaveUp ? null : track,
    tracks,
    // A track that never starts is given up, as the felt's end B is: the backs draw their own, rather than rebaking every check for ever.
    { onRebake: tracks.rebake, holdsOff: tracks.live, onGiveUp: () => setGaveUp(true) }
  );

  const radius = CardGloss.spot.radius * s;
  const side = Math.ceil(2 * radius);
  const blob = useMemo(() => blobOf(side / radius), [side, radius]);
  return (
    <View testID="card-gloss" pointerEvents="none" style={[StyleSheet.absoluteFill, (live || gaveUp) && styles.live]} {...a11yHidden()}>
      {pictures.map((picture, end) => (
        <Animated.View key={end} ref={end ? fadeBNode : fadeANode} pointerEvents="none" style={[StyleSheet.absoluteFill, { opacity: end ? lean : 1 - lean }, motion[end]]}>
          <View pointerEvents="none" style={tilt}>
            <View pointerEvents="none" style={[{ position: "absolute", left: -w, top: -w, width: frame.w, height: frame.h }, picture]} />
          </View>
        </Animated.View>
      ))}
      <View pointerEvents="none" style={tilt}>
        <View pointerEvents="none" style={{ position: "absolute", left: 0, top: 0, width: boxW, height: boxH, overflow: "hidden", ...maskOf(shapes, boxW, boxH) }}>
          <Animated.View ref={spotNode} pointerEvents="none" style={[{ position: "absolute", left: spot.x - radius, top: spot.y - radius, width: side, height: side, opacity: spot.alpha }, blob, motion[2]]} />
        </View>
      </View>
    </View>
  );
}, sameGloss);

type NodeRef = React.ComponentRef<typeof Animated.View>;

interface Shape {
  cx: number;
  cy: number;
  rect: { x: number; y: number; width: number; height: number; rx: number; transform: string };
  /** The backs painted over this one, which hide what is drawn on it. */
  over: number[];
}

function silhouettes(cards: readonly ArcCard[], boxW: number, w: number, h: number): Shape[] {
  const reach = Math.hypot(w, h);
  const rx = cardRadius(w);
  const shapes = cards.map((c) => {
    const x = boxW / 2 + c.x;
    const cx = x + w / 2;
    const cy = c.y + h / 2;
    return { cx, cy, rect: { x, y: c.y, width: w, height: h, rx, transform: `rotate(${c.rot} ${cx} ${cy})` }, over: [] as number[] };
  });
  shapes.forEach((a, i) => {
    for (let j = i + 1; j < shapes.length; j++) if (Math.hypot(shapes[j]!.cx - a.cx, shapes[j]!.cy - a.cy) < reach) a.over.push(j);
  });
  return shapes;
}

const rect = (r: Shape["rect"], fill: string) => `<rect x='${r.x}' y='${r.y}' width='${r.width}' height='${r.height}' rx='${r.rx}' transform='${r.transform}' fill='${fill}'/>`;
const stops = (list: typeof SPOT_STOPS | typeof STREAK_STOPS) => list.map((s) => `<stop offset='${s.at}' stop-color='${s.color}' stop-opacity='${s.alpha}'/>`).join("");

/** The back nearest the lamp where it rests: the spot's slide is posed in its frame, which is the frame the mockup lights it in. */
function spotOf({ ends, centre }: { ends: readonly [Shown, Shown]; centre: Shown }, placed: readonly Placed[], cards: readonly ArcCard[], shapes: Shape[], s: number, w: number, h: number) {
  const near = placed.reduce((best, p, i) => (Math.hypot(p.x - centre.lx, p.y - centre.ly) < Math.hypot(placed[best]!.x - centre.lx, placed[best]!.y - centre.ly) ? i : best), 0);
  const box = { w: w / s, h: h / s };
  const pose = spotPose(centre, placed[near]!, box);
  const rot = cards[near]!.rot;
  const t = (rot * Math.PI) / 180;
  const dx = pose.x * s - w / 2;
  const dy = pose.y * s - h / 2;
  return {
    x: shapes[near]!.cx + dx * Math.cos(t) - dy * Math.sin(t),
    y: shapes[near]!.cy + dx * Math.sin(t) + dy * Math.cos(t),
    alpha: pose.alpha,
    rot,
    slide: { a: spotPose(ends[0], placed[near]!, box), b: spotPose(ends[1], placed[near]!, box), centre: pose },
  };
}

const svgUrl = (svg: string) => `url("data:image/svg+xml;utf8,${encodeURIComponent(svg)}")`;

/**
 * An SVG drawn as its box's background: one element the browser rasterises once, where the same SVG inline is an element per shape for
 * style to walk. Its box is whole points wide and high, its view box grown to match: the browser snaps an image's box to whole pixels and
 * scales the picture into it, which a fractional box would shift against the backs it lights.
 */
const pictureOf = (svg: string): ViewStyle => ({ backgroundImage: svgUrl(svg), backgroundSize: "100% 100%", backgroundRepeat: "no-repeat" }) as ViewStyle;

/** The spot's blob, of radius 1, in a square `side` radii wide. */
const blobOf = (side: number) =>
  pictureOf(`<svg xmlns='http://www.w3.org/2000/svg' viewBox='-1 -1 ${side} ${side}'><defs><radialGradient id='s' cx='0' cy='0' r='1' gradientUnits='userSpaceOnUse'>${stops(SPOT_STOPS)}</radialGradient></defs><circle r='1' fill='url(#s)'/></svg>`);

/** The backs' silhouettes as a static CSS mask: the one clip that follows them, and that leaves the spot free to slide beneath it. */
function maskOf(shapes: Shape[], boxW: number, boxH: number): ViewStyle {
  const svg = `<svg xmlns='http://www.w3.org/2000/svg' width='${boxW}' height='${boxH}'>${shapes.map((shape) => rect(shape.rect, "#000")).join("")}</svg>`;
  return { maskImage: svgUrl(svg), maskSize: "100% 100%", maskRepeat: "no-repeat" } as ViewStyle;
}

/** One end's streaks as a single picture: each back's band, in the back's own frame, masked by the backs painted over it. As XML, so that a rebake redraws one picture per end and no per-back element. */
function streakXml(end: number, shapes: Shape[], cards: readonly ArcCard[], poses: readonly (readonly [StreakEnd, StreakEnd])[], s: number, w: number, h: number, boxW: number, boxH: number, frame: { w: number; h: number }): string {
  const band = bandBox(w, h, CardGloss.streak.width);
  const masks = shapes
    .map((shape, i) => `<mask id='v${end}_${i}' maskUnits='userSpaceOnUse' x='${-w}' y='${-h}' width='${boxW + 2 * w}' height='${boxH + 2 * h}'>${rect(shape.rect, "#fff")}${shape.over.map((j) => rect(shapes[j]!.rect, "#000")).join("")}</mask>`)
    .join("");
  const bands = shapes
    .map((shape, i) => {
      const e = poses[i]![end];
      const place = `translate(${shape.cx} ${shape.cy}) rotate(${cards[i]!.rot}) translate(${e.x * s} ${e.y * s}) rotate(${(e.ang * 180) / Math.PI})`;
      return `<g mask='url(#v${end}_${i})'><g transform='${place}'><rect x='${-band.w / 2}' y='${-band.h / 2}' width='${band.w}' height='${band.h}' fill='url(#g${end})' opacity='${e.opacity}'/></g></g>`;
    })
    .join("");
  const gradient = `<linearGradient id='g${end}' x1='0' y1='0' x2='0' y2='1'>${stops(STREAK_STOPS)}</linearGradient>`;
  return `<svg xmlns='http://www.w3.org/2000/svg' width='${frame.w}' height='${frame.h}' viewBox='${-w} ${-w} ${frame.w} ${frame.h}'><defs>${gradient}${masks}</defs>${bands}</svg>`;
}

const styles = StyleSheet.create({ live: { opacity: 0 } });
