import { memo, useMemo } from "react";
import { Image, Platform, View, type ViewStyle } from "react-native";
import Animated, { useAnimatedStyle, type SharedValue } from "react-native-reanimated";
import { Asset } from "expo-asset";
import { HELD_BACK_ART } from "@/components/CardView";
import { ART_FILL, cardRadius } from "@/components/cardFaceModel";
import { between, flattened, type HeldBack } from "@/components/fanGeometry";
import { a11yHidden } from "@/lib/a11y";
import type { CardBackId } from "@/lib/cosmetics";

const WEB = Platform.OS === "web";
const ANDROID = Platform.OS === "android";

/** The part of a back its light falls on, inside the ivory edge: an edge the light greys reads as a dirty card. */
const FIELD = { x: 0.0375, y: 0.0275 };

const percent = (share: number) => `${(100 * share).toFixed(1)}%`;

/** A back's light, top first, over its art. Plain gradients: React Native has no blend mode for one. */
function layers({ light: { sheen, at, dark } }: HeldBack): string[] {
  const shade = `rgba(0,0,0,${dark.toFixed(3)})`;
  return [
    `linear-gradient(105deg, rgba(255,255,255,0) ${percent(at - 0.26)}, rgba(255,255,255,${sheen.toFixed(3)}) ${percent(at)}, rgba(255,255,255,0) ${percent(at + 0.22)})`,
    `linear-gradient(${shade}, ${shade})`,
  ];
}

/** Its shadow on the back behind it and on the cloth, down the screen however it is turned: the contact, then the fall. */
function shadow({ down: { x, y } }: HeldBack): string {
  const at = (far: number, blur: number, alpha: number) => `${(far * x).toFixed(2)}px ${(far * y).toFixed(2)}px ${(blur * Math.hypot(x, y)).toFixed(2)}px rgba(0,0,0,${alpha})`;
  return [at(0.3, 0.8, 0.6), at(2, 4, 0.42)].join(", ");
}

/** Where a back stands: its middle on the hand's grip, turned there by its whole baked chain. */
function placed(back: HeldBack): ViewStyle {
  return {
    position: "absolute",
    left: -back.w / 2,
    top: -back.h / 2,
    width: back.w,
    height: back.h,
    borderRadius: cardRadius(back.w),
    boxShadow: shadow(back),
  } as ViewStyle;
}

const drawnBy = (matrix: number[]) => (ANDROID ? matrix : flattened(matrix));

/** One back in a seat's hand; `zIndex` is its place in the hand's own paint order. Web stacks its art and its light in one element's backgrounds; React Native's gradients take no image layer, so there the art lies under one overlay carrying the light. */
export const SeatBack = memo(function SeatBack({ id, back, left, closed, backId, zIndex }: {
  id: string;
  back: HeldBack;
  /** Where it stood in the hand before cards left it, and how far it has closed up from there. */
  left: Pick<HeldBack, "matrix"> | undefined;
  closed: SharedValue<number>;
  backId: CardBackId;
  zIndex: number;
}) {
  const art = HELD_BACK_ART[backId]();
  const light = layers(back);
  const field = `${percent(1 - 2 * FIELD.x)} ${percent(1 - 2 * FIELD.y)}`;
  const painted = WEB && { backgroundImage: [...light, `url("${Asset.fromModule(art).uri}")`].join(", "), backgroundSize: `${field}, ${field}, 100% 100%`, backgroundPosition: "center", backgroundRepeat: "no-repeat" };
  const inside = { position: "absolute", left: FIELD.x * back.w, right: FIELD.x * back.w, top: FIELD.y * back.h, bottom: FIELD.y * back.h, backgroundImage: light.join(", ") } as ViewStyle;
  const to = useMemo(() => drawnBy(back.matrix), [back]);
  const from = useMemo(() => (left ? drawnBy(left.matrix) : null), [left]);
  const standing = useAnimatedStyle(() => {
    const matrix = from ? between(from, to, closed.value) : to;
    // React Native Web writes `matrix` as a 2D `matrix()`; the 16 numbers are CSS's `matrix3d`.
    return { transform: [WEB ? ({ matrix3d: matrix } as never) : { matrix }] };
  });
  return (
    <Animated.View testID="seat-back" nativeID={`card-${id}`} style={[placed(back), { zIndex }, painted as ViewStyle, standing]}>
      {!WEB && <Image source={art} style={ART_FILL} resizeMode="stretch" {...a11yHidden()} />}
      {!WEB && <View style={inside} />}
    </Animated.View>
  );
});
