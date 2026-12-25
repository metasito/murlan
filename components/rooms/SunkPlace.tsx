import React, { type ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import { CARD_TALL } from "@/components/homeCardField";
import { Picture } from "@/components/parts/Picture";
import { suitOf } from "@/components/rooms/suits";
import { a11yHidden } from "@/lib/a11y";
import { EnamelEdge, SunkRoom, TOUCH_TARGET_MIN } from "@/lib/theme";

/** Everything here in the place's widths, as the frame's own (components/parts/Frame.tsx). */
const CORNER = 0.092;
const RIM = 0.05;
const WINDOW_CORNER = 0.055;
const SUIT = 0.42;

/** Its suit, of a place `w` wide. */
export const SuitIn = ({ seat, w }: { seat: number; w: number }) => <Picture source={suitOf(seat)} resizeMode="contain" style={{ width: w * SUIT, height: w * SUIT }} />;

/** Where a frame has stood: its outline pressed into the wall, dark above where the wall hangs over it and lit along its lower edge. */
export function SunkPlace({ w, children }: { w: number; children?: ReactNode }) {
  return (
    <View style={[styles.place, { width: w, height: w * CARD_TALL, borderRadius: w * CORNER, padding: w * RIM, boxShadow: EnamelEdge.pressed(w) }]} {...a11yHidden()}>
      <View style={[styles.window, { borderRadius: w * WINDOW_CORNER, boxShadow: EnamelEdge.window(w) }]}>{children}</View>
    </View>
  );
}

/** A place nobody has, by itself. */
export const FreePlace = ({ w, seat }: { w: number; seat: number }) => (
  <SunkPlace w={w}>
    <SuitIn seat={seat} w={w} />
  </SunkPlace>
);

const styles = StyleSheet.create({
  place: { minWidth: TOUCH_TARGET_MIN, backgroundColor: SunkRoom.rim },
  window: { flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: SunkRoom.window },
});
