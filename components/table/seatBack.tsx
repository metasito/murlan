import { memo, useMemo } from "react";
import { Image, Platform, StyleSheet, View, type ViewStyle } from "react-native";
import Animated, { useAnimatedStyle, type SharedValue } from "react-native-reanimated";
import { Asset } from "expo-asset";
import { useBackArt } from "@/components/CardView";
import { ART_FILL, cardRadius } from "@/components/cardFaceModel";
import { between, flattened, onPage, reachOf, type HeldBack } from "@/components/fanGeometry";
import { a11yHidden } from "@/lib/a11y";
import { inPixels } from "@/lib/motion";
import { cardEdge, Colors } from "@/lib/theme";
import type { CardBackId } from "@/lib/cosmetics";

const WEB = Platform.OS === "web";
const ANDROID = Platform.OS === "android";

const black = (alpha: number) => `rgba(0,0,0,${alpha.toFixed(3)})`;

/** The shade over a back whose seat is out of the trick. Over each back, never a filter on the hand: iOS draws brightness as a layer of the filtered view's own size, and the hand's has none. */
const DOWN = 0.3;

/** A back's light, top first, over its art. Plain gradients: React Native has no blend mode for one. */
function layers({ light: { head, foot, dark } }: HeldBack, down: boolean): string {
  return [
    ...(down ? [`linear-gradient(${black(DOWN)}, ${black(DOWN)})`] : []),
    `linear-gradient(to top, ${black(foot)}, ${black(0.3 * foot)} 30%, rgba(0,0,0,0) 60%)`,
    `linear-gradient(to bottom, rgba(255,255,255,${head.toFixed(3)}), rgba(255,255,255,0) 55%)`,
    `linear-gradient(${black(dark)}, ${black(dark)})`,
  ].join(", ");
}

/** Where a back stands: its middle on the hand's grip, turned there by its whole baked chain. */
function placed(back: HeldBack, { w, h }: Box): ViewStyle {
  return {
    position: "absolute",
    left: -w / 2,
    top: -h / 2,
    width: w,
    height: h,
    backgroundColor: Colors.cardPaperEdge,
    borderRadius: cardRadius(back.w),
    ...cardEdge(back.casts.map(({ x, y, blur, alpha }) => `${x}px ${y}px ${blur}px rgba(0,0,0,${alpha})`).join(", ")),
  } as ViewStyle;
}

type Box = Pick<HeldBack, "w" | "h">;

/** A page's box stands on whole points and its matrix does the rest: a browser moves a box's sides to whole pixels before it turns it, and further on a coarser screen. */
const boxOf = ({ w, h }: HeldBack): Box => (WEB ? { w: 2 * Math.round(w / 2), h: 2 * Math.round(h / 2) } : { w, h });

/** A page's six numbers. An upright back is drawn as wide as its box: a side that stands straight between two points is moved to a pixel too. */
function onWholePoints(six: number[]): number[] {
  return Math.abs(six[1]!) < 1e-6 ? [1, ...six.slice(1)] : six;
}

/** The numbers its `matrix` is written with: a page's six, or a view's sixteen. */
const drawnBy = ({ matrix, corners }: Pick<HeldBack, "matrix" | "corners">, { w, h }: Box) => (WEB ? onWholePoints(onPage({ w, h, corners })) : ANDROID ? matrix : flattened(matrix));

/** One back in a seat's hand; `zIndex` is its place in the hand's own paint order. Web stacks its art and its light in one element's backgrounds; React Native's gradients take no image layer, so there the art lies under one overlay carrying the light. */
export const SeatBack = memo(function SeatBack({ id, back, left, closed, nearer, backId, zIndex, down }: {
  id: string;
  back: HeldBack;
  /** Where it stood in the hand before cards left it, and how far it has closed up from there. */
  left: Pick<HeldBack, "matrix" | "corners"> | undefined;
  closed: SharedValue<number>;
  /** How much larger its hand is held about the grip, where the hand's own view does not draw it so. */
  nearer: SharedValue<number> | undefined;
  backId: CardBackId;
  zIndex: number;
  /** Its seat has passed: a shade darker. */
  down: boolean;
}) {
  const art = useBackArt(backId, back.w);
  const light = layers(back, down);
  const painted = WEB && { backgroundImage: `${light}, url("${Asset.fromModule(art).uri}")`, backgroundSize: "100% 100%", backgroundRepeat: "no-repeat" };
  const box = useMemo(() => boxOf(back), [back]);
  const to = useMemo(() => drawnBy(back, box), [back, box]);
  const from = useMemo(() => (left ? drawnBy(left, box) : null), [left, box]);
  const reach = useMemo(() => (left ? reachOf(left.corners, back.corners) : 0), [left, back]);
  const standing = useAnimatedStyle(() => {
    const stands = from ? between(from, to, inPixels(closed.value, reach)) : to;
    const s = nearer ? nearer.value : 1;
    // Rows x and y: its middle is on the grip, so this is the hand's own scale. Never on the web, whose hand's own view is scaled.
    return { transform: [{ matrix: s === 1 ? stands : stands.map((v, i) => (i % 4 < 2 ? v * s : v)) }] };
  });
  return (
    <Animated.View testID="seat-back" nativeID={`card-${id}`} style={[placed(back, box), { zIndex }, painted as ViewStyle, standing]}>
      {!WEB && <Image source={art} style={ART_FILL} resizeMode="stretch" fadeDuration={0} {...a11yHidden()} />}
      {!WEB && <View style={[StyleSheet.absoluteFill, { borderRadius: cardRadius(back.w), backgroundImage: light } as ViewStyle]} />}
    </Animated.View>
  );
});
