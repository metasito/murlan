// The spoken name of a card, for accessibility labels and announcements.
//
// Runtime imports relative, so `node --test` can load it — docs/agents/checks.md,
// "Node's TypeScript loader".
//
// `t` is a parameter rather than a hook call so this stays pure and testable.

import type { Card } from "@/lib/game/gameEngine";
import type { TFn } from "@/lib/i18n";
import type { TranslationKey } from "@/shared/i18n";
import { getCardDisplayRank, getSuitSymbol } from "./game/gameEngine.ts";

// Only the ranks whose spoken word differs from the glyph printed on the card.
// Numbers speak as themselves.
const RANK_SPOKEN_KEYS: Record<string, TranslationKey> = {
  A: "cards.rankAce",
  J: "cards.rankJack",
  Q: "cards.rankQueen",
  K: "cards.rankKing",
};

const SUIT_SPOKEN_KEYS: Record<string, TranslationKey> = {
  hearts: "cards.suitHearts",
  diamonds: "cards.suitDiamonds",
  clubs: "cards.suitClubs",
  spades: "cards.suitSpades",
};

/** "Asso", not the "A" printed on the card. A numeric rank speaks as itself. */
export function rankSpokenName(rank: string, t: TFn): string {
  const key = RANK_SPOKEN_KEYS[rank];
  return key ? t(key) : rank;
}

/** "" for a suitless card, so it can be interpolated without a guard at each call site. */
export function suitSpokenName(suit: string | null, t: TFn): string {
  const key = suit ? SUIT_SPOKEN_KEYS[suit] : undefined;
  return key ? t(key) : "";
}

/**
 * The full name of one card: "Asso di Cuori". The two jokers are named apart
 * because they are not interchangeable — the red one beats the black one.
 */
export function cardSpokenName(card: Card, t: TFn): string {
  if (card.isJoker) {
    return t(card.rank === "joker_colored" ? "cardView.jokerColored" : "cardView.jokerBlack");
  }
  return t("cards.nameFormat", {
    rank: rankSpokenName(card.rank, t),
    suit: suitSpokenName(card.suit, t),
  });
}

/** A card as its corner prints it: rank and suit glyph. */
export function cardShortName(card: Card): string {
  return `${getCardDisplayRank(card.rank)}${getSuitSymbol(card.suit)}`;
}
