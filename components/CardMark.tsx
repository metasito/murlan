import { StyleSheet, View } from "react-native";
import { CARD_W, cardRadius } from "@/components/cardFaceModel";
import { Colors } from "@/lib/theme";

const MARK = 3;

/** The line round the one card to tap, on a view the card's own size; `tail` is what the card runs on under it. A border: a shadow's spread draws no line on an older Android. */
export function CardMark({ scale, tail = 0, testID }: { scale: number; tail?: number; testID: string }) {
  return <View testID={testID} pointerEvents="none" style={[styles.mark, { bottom: -MARK - tail, borderRadius: cardRadius(CARD_W(scale)) + MARK }]} />;
}

const styles = StyleSheet.create({
  mark: { position: "absolute", left: -MARK, right: -MARK, top: -MARK, borderWidth: MARK, borderColor: Colors.mark },
});
