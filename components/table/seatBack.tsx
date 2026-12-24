import { memo } from "react";
import { Image, Platform, StyleSheet, View, type ViewStyle } from "react-native";
import { Asset } from "expo-asset";
import { BACK_ART } from "@/components/CardView";
import { ART_FILL, cardRadius } from "@/components/cardFaceModel";
import { flattened, type HeldBack } from "@/components/fanGeometry";
import { a11yHidden } from "@/lib/a11y";
import type { CardBackId } from "@/lib/cosmetics";
import { TableLook } from "@/lib/theme";

const CLEAR = "linear-gradient(transparent, transparent)";
const WEB = Platform.OS === "web";
const ANDROID = Platform.OS === "android";

/**
 * A back's light, top first, over its art: the shade of the card over it, gone by the grip, since carried down to the pinch it
 * stacks thirteen deep and reads as a block; then the light on its top; then how far into the hand it lies. Plain gradients:
 * React Native has no blend mode for one, and one that brightens the art turns it another colour.
 */
function layers({ light: { lit, top, foot }, cast }: HeldBack): string[] {
  return [
    cast ? `linear-gradient(${cast.angle}deg, rgba(0,0,0,0) ${cast.from}px, rgba(0,0,0,.42) ${cast.to}px)` : CLEAR,
    `linear-gradient(to bottom, rgba(255,255,255,${lit.toFixed(3)}), rgba(255,255,255,0) 60%)`,
    `linear-gradient(to bottom, rgba(0,0,0,${top.toFixed(3)}), rgba(0,0,0,${foot.toFixed(3)}))`,
  ];
}

/** Each layer over the whole back but the first, the next back's shade, which ends at the grip: below it that back's foot no longer covers it. */
const sizes = ({ origin }: HeldBack, count: number) => [`100% ${origin.y}px`, ...Array<string>(count - 1).fill("100% 100%")].join(", ");

/** Where a back stands: its box on the hand's grip, turned there by its whole baked chain. */
function placed(back: HeldBack): ViewStyle {
  const matrix = ANDROID ? back.matrix : flattened(back.matrix);
  return {
    position: "absolute",
    left: -back.origin.x,
    top: -back.origin.y,
    width: back.w,
    height: back.h,
    borderRadius: cardRadius(back.w),
    transformOrigin: [back.origin.x, back.origin.y, 0],
    // React Native Web writes `matrix` as a 2D `matrix()`; the 16 numbers are CSS's `matrix3d`.
    transform: [WEB ? ({ matrix3d: matrix } as never) : { matrix }],
  } as ViewStyle;
}

/** One back in a seat's hand; `zIndex` is its place in the hand's own paint order. Web stacks its art and its light in one element's backgrounds; React Native's gradients take no image layer, so there the art lies under one overlay carrying the light. */
export const SeatBack = memo(function SeatBack({ id, back, backId, zIndex }: { id: string; back: HeldBack; backId: CardBackId; zIndex: number }) {
  const art = BACK_ART[backId]();
  const paint = layers(back);
  if (WEB) paint.push(`url("${Asset.fromModule(art).uri}")`);
  const painted = { backgroundImage: paint.join(", "), backgroundSize: sizes(back, paint.length), backgroundRepeat: "no-repeat" } as ViewStyle;
  const round = { borderRadius: cardRadius(back.w) };
  return (
    <View testID="seat-back" nativeID={`card-${id}`} style={[placed(back), { zIndex, backgroundColor: TableLook.ivory }, WEB && painted]}>
      {!WEB && <Image source={art} style={[ART_FILL, round]} resizeMode="stretch" {...a11yHidden()} />}
      {!WEB && <View style={[StyleSheet.absoluteFill, round, painted]} />}
    </View>
  );
});
