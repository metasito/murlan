import React from "react";
import { Image, StyleSheet } from "react-native";
import { CardView } from "@/components/CardView";
import { CARD_BACK_W, cardRadius } from "@/components/cardFaceModel";
import { a11yHidden } from "@/lib/a11y";
import type { CardBackId } from "@/lib/cosmetics";
import type { Card } from "@/lib/game/gameEngine";

/** Face-down cards never draw a face; `CardView` still needs a card. */
const STAND_IN: Card = { id: "look", rank: "3", suit: "spades", isJoker: false };

/** The backs sharp at any size they have here. No other page asks for them. */
const LARGE: Record<CardBackId, () => number> = {
  smeraldo: () => require("../assets/images/cards/large/back_smeraldo.webp") as number,
  oro: () => require("../assets/images/cards/large/back_oro.webp") as number,
  rubino: () => require("../assets/images/cards/large/back_rubino.webp") as number,
  zaffiro: () => require("../assets/images/cards/large/back_zaffiro.webp") as number,
  inchiostro: () => require("../assets/images/cards/large/back_inchiostro.webp") as number,
};

/** A back to choose, or the one chosen: the table's own card, under its large picture as soon as that has come. */
export function LookBack({ back, w }: { back: CardBackId; w: number }) {
  return (
    <>
      <CardView card={STAND_IN} faceDown backId={back} scale={w / CARD_BACK_W(1)} decorative />
      <Image testID="look-back" source={LARGE[back]()} resizeMode="stretch" fadeDuration={0} style={[styles.over, { borderRadius: cardRadius(w) }]} {...a11yHidden()} />
    </>
  );
}

const styles = StyleSheet.create({ over: { position: "absolute", top: 0, left: 0, width: "100%", height: "100%" } });
