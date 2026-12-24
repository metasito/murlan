import { memo } from "react";
import { Image, StyleSheet, View, type ViewStyle } from "react-native";
import { BACK_ART } from "@/components/CardView";
import { ART_FILL, cardRadius } from "@/components/cardFaceModel";
import type { HeldBack } from "@/components/fanGeometry";
import { a11yHidden } from "@/lib/a11y";
import { getCardBack, type CardBackId } from "@/lib/cosmetics";
import { TableLook } from "@/lib/theme";

/** The shade a back throws on the one under it, in shares of its height. */
const CAST = { y: 0.05, blur: 0.12 };

/** Where a back stands: its box on the hand's grip, turned about it. */
function placed({ w, h, origin, rot }: HeldBack): ViewStyle {
  return {
    left: -origin.x,
    top: -origin.y,
    width: w,
    height: h,
    borderRadius: cardRadius(w),
    transformOrigin: [origin.x, origin.y, 0],
    transform: [{ rotate: `${rot}deg` }],
    boxShadow: `0px ${CAST.y * h}px ${CAST.blur * h}px ${TableLook.shade}`,
  };
}

/** One back in a seat's hand; `zIndex` is its place in the hand's own paint order. */
export const SeatBack = memo(function SeatBack({ id, back, backId, zIndex }: { id: string; back: HeldBack; backId: CardBackId; zIndex: number }) {
  return (
    <View testID="seat-back" nativeID={`card-${id}`} style={[styles.back, placed(back), { zIndex, backgroundColor: getCardBack(backId).field[2] }]}>
      <Image source={BACK_ART[backId]()} style={[ART_FILL, { borderRadius: cardRadius(back.w) }]} resizeMode="stretch" {...a11yHidden()} />
    </View>
  );
});

const styles = StyleSheet.create({ back: { position: "absolute" } });
