import React from "react";
import { CardView } from "@/components/CardView";
import { CARD_BACK_W } from "@/components/cardFaceModel";
import type { CardBackId } from "@/lib/cosmetics";
import type { Card } from "@/lib/game/gameEngine";

/** Face-down cards never draw a face; `CardView` still needs a card. */
const STAND_IN: Card = { id: "look", rank: "3", suit: "spades", isJoker: false };

/** A back to choose, or the one chosen, `w` across. */
export function LookBack({ back, w }: { back: CardBackId; w: number }) {
  return <CardView card={STAND_IN} faceDown backId={back} scale={w / CARD_BACK_W(1)} decorative />;
}
