import React from "react";
import { StyleSheet, View, type ViewStyle } from "react-native";
import { CARD_H, CARD_W } from "@/components/cardFaceModel";
import { CardView } from "@/components/CardView";
import { a11yHidden } from "@/lib/a11y";
import type { Card } from "@/lib/game/gameEngine";

/** Cards as they are held, in shares of one: how far each one's corner shows, how much it leans, and how much lower the outer ones hang. */
const FAN = { most: 5, step: 0.36, lean: 5, sag: 0.018, side: 0.1 };
const FAN_WIDE = 1 + (FAN.most - 1) * FAN.step + 2 * FAN.side;
const FAN_TALL = 1.16;

export function CardFan({ cards, w, h, compact }: { cards: Card[]; w: number; h: number; compact?: boolean }) {
  const scale = Math.min(w / (CARD_W(1) * FAN_WIDE), h / (CARD_H(1) * FAN_TALL));
  const [cardW, cardH] = [CARD_W(scale), CARD_H(scale)];
  const held = (i: number): ViewStyle => {
    const off = i - (cards.length - 1) / 2;
    return { left: (w - cardW) / 2 + off * FAN.step * cardW, top: (h - cardH * FAN_TALL) / 2 + off * off * FAN.sag * cardH, transform: [{ rotate: `${off * FAN.lean}deg` }] };
  };
  return (
    <View style={{ width: w, height: h }} {...a11yHidden()}>
      {cards.map((c, i) => (
        <View key={c.id} style={[styles.held, held(i)]}>
          <CardView card={c} scale={scale} compact={compact} decorative />
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({ held: { position: "absolute" } });
