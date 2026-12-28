import type { ReactNode } from "react";
import { StyleSheet, type TextProps } from "react-native";
import { tableFontSize } from "@/components/cardFaceModel";
import { Font, TableLook } from "@/lib/theme";
import { WORD_FS } from "./clothFit";
import { TableText } from "./TableText";

const DEEP = 2;

/** Words laid on the cloth itself, under every card: gold for what is the viewer's to do, ivory for anybody else's. */
export function ClothWord({ scale, height, mine, size = WORD_FS, testID, numberOfLines, children }: Pick<TextProps, "numberOfLines" | "testID"> & { scale: number; height: number; mine: boolean; /** Set smaller where a sentence would leave its room. */ size?: number; children: ReactNode }) {
  const set = { fontSize: tableFontSize(size, scale), lineHeight: height, textShadowOffset: { width: 0, height: DEEP * scale } };
  return mine ? (
    <TableText testID={testID} numberOfLines={numberOfLines} style={[styles.mine, set]}>
      {children}
    </TableText>
  ) : (
    <TableText testID={testID} numberOfLines={numberOfLines} style={[styles.theirs, set]}>
      {children}
    </TableText>
  );
}

const styles = StyleSheet.create({
  // Android draws no shadow of radius 0.
  mine: { flexShrink: 1, fontFamily: Font.display, textAlign: "center", color: TableLook.gold, textShadowColor: TableLook.goldSide, textShadowRadius: 1 },
  theirs: { flexShrink: 1, fontFamily: Font.display, textAlign: "center", color: TableLook.ivory, textShadowColor: TableLook.shade, textShadowRadius: 1 },
});
