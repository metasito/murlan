import { memo } from "react";
import { Image, Platform, StyleSheet, View, type ViewStyle } from "react-native";
import { Asset } from "expo-asset";
import { BACK_ART } from "@/components/CardView";
import { cardRadius } from "@/components/cardFaceModel";
import { flattened, type HeldBack } from "@/components/fanGeometry";
import { a11yHidden } from "@/lib/a11y";
import { getCardBack, type CardBackId } from "@/lib/cosmetics";
import { withAlpha } from "@/lib/theme";
import { ShadeBox, type ShadeStyle } from "./LampGloss";

// Lengths are in the mockup's units (#2192): px of a 42-point-tall back, scaled by `s`.
const LAMP_INK = "255,240,214";
const CLEAR = "linear-gradient(transparent, transparent)";
/** How wide the light on a card's long edge is at its top; it narrows to nothing at the grip. */
const HAIRLINE = 1.2;
const UNIT_H = 42;

const WEB = Platform.OS === "web";
const ANDROID = Platform.OS === "android";

/**
 * A back's paint layers, top first, over its art. A card is a third of a millimetre thick, so between two of them is only a
 * hairline of the back's own ink on the upper one's edge and its short shade on the lower, both gone by the grip: either carried
 * down to the pinch stacks thirteen deep there and reads as a block. Laid on plainly, with no blend mode: one that brightens
 * the art turns it another colour, and React Native has none for a gradient. All gradients, none stopping hard: a card on the
 * felt carries no shadow of its own (`tests/native/tableCards.test.tsx`), a border reads as a second frame
 * (`tests/e2e/cardScale.spec.ts`), and a hard stop under a point wide lands on different device pixels at DPR 2 and 3
 * (`tests/e2e/tableDpr3.spec.ts`).
 */
function layers({ light, cast, h, origin }: HeldBack, front: boolean, mirrored: boolean, ink: string): string[] {
  const s = h / UNIT_H;
  const { lit, top, foot } = light ?? { lit: 0, top: 0, foot: 0 };
  const covered = front ? null : cast;
  const lean = 90 + (Math.atan((HAIRLINE * s) / origin.y) * 180) / Math.PI;
  return [
    covered ? `linear-gradient(${covered.angle}deg, rgba(0,0,0,0) ${covered.from}px, rgba(0,0,0,.4) ${covered.to}px)` : CLEAR,
    `linear-gradient(${mirrored ? 360 - lean : lean}deg, ${withAlpha(ink, covered ? 0.5 : 0.65)}, ${withAlpha(ink, 0)} ${HAIRLINE * s}px)`,
    `linear-gradient(to bottom, ${withAlpha(ink, 0.5)}, ${withAlpha(ink, 0)} ${s}px)`,
    `linear-gradient(to bottom, rgba(${LAMP_INK},${lit.toFixed(3)}), rgba(${LAMP_INK},0) 60%)`,
    `linear-gradient(to bottom, rgba(0,0,0,${top.toFixed(3)}), rgba(0,0,0,${foot.toFixed(3)}))`,
  ];
}

/** Each layer over the whole back but the first, the next back's shade, which ends at the grip: below it that back's foot no longer covers it. */
const sizes = ({ h, origin }: HeldBack, count: number) => [`100% ${origin.y}px`, ...Array<string>(count - 1).fill("100% 100%")].join(", ");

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

interface SeatBackProps {
  id: string;
  back: HeldBack;
  /** The one the hand's other cards lie under, whatever is still to be dealt over it. */
  front: boolean;
  mirrored: boolean;
  backId: CardBackId;
  /** The lamp's level over it (`useLevelShade`). */
  dim: ShadeStyle;
  /** Its place in the hand's own paint order. */
  zIndex: number;
}

/** One back in a seat's hand. Web stacks its art and every light in one element's backgrounds; React Native's gradients take no image layer, so there the art lies under one overlay carrying the light. */
export const SeatBack = memo(function SeatBack({ id, back, front, mirrored, backId, dim, zIndex }: SeatBackProps) {
  const { field, ink } = getCardBack(backId);
  const art = BACK_ART[backId]();
  const paint = layers(back, front, mirrored, ink);
  if (WEB) paint.push(`url("${Asset.fromModule(art).uri}")`);
  const painted = { backgroundImage: paint.join(", "), backgroundSize: sizes(back, paint.length), backgroundRepeat: "no-repeat" } as ViewStyle;
  const round = { borderRadius: cardRadius(back.w) };
  return (
    <View testID="seat-back" nativeID={`card-${id}`} style={[placed(back), { zIndex, backgroundColor: field[2] }, WEB && painted]}>
      {!WEB && <Image source={art} style={[StyleSheet.absoluteFill, round]} resizeMode="stretch" {...a11yHidden()} />}
      {!WEB && <View style={[StyleSheet.absoluteFill, round, painted]} />}
      <ShadeBox dim={dim} width={back.w} height={back.h} />
    </View>
  );
});
