import React from "react";
import { StyleSheet, View } from "react-native";
import { CARD_H, CARD_W } from "@/components/cardFaceModel";
import { CardView } from "@/components/CardView";
import { a11yHidden } from "@/lib/a11y";
import type { Card } from "@/lib/game/gameEngine";

/** A few cards held open. However many, they spread one card's width and lean this far at either end. */
const HELD = { share: 0.84, lean: 11, sag: 0.045, rise: 0.02, tall: 1.14 };

/** How large the cards are for a fan to fill `w` by `h`. */
export const fanScale = (w: number, h: number) => Math.min((w * HELD.share) / (2 * CARD_W(1)), h / (CARD_H(1) * HELD.tall));

/** The large thing beside a slab, where what the screen is about is cards. */
export function CardFan({ cards, scale }: { cards: readonly Card[]; scale: number }) {
  const w = CARD_W(scale);
  const h = CARD_H(scale);
  const half = (cards.length - 1) / 2;
  return (
    <View testID="card-fan" style={[styles.fan, { width: 2 * w, height: h * HELD.tall }]} {...a11yHidden()}>
      {cards.map((card, i) => {
        const off = (i - half) / half;
        return (
          <View key={card.id} style={[styles.card, { left: (w * (off + 1)) / 2, top: h * (HELD.rise + off * off * HELD.sag), transform: [{ rotate: `${off * HELD.lean}deg` }] }]}>
            <CardView card={card} scale={scale} decorative />
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  fan: { alignSelf: "center" },
  card: { position: "absolute" },
});
