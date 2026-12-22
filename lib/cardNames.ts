// What a card is called: its spoken name, for accessibility labels and announcements, and the
// short form table copy writes.
//
// Runtime imports relative, so `node --test` can load it — docs/agents/checks.md,
// "Node's TypeScript loader".
//
// `t` is a parameter rather than a hook call so this stays pure and testable.

import { getCardDisplayRank, getSuitSymbol, type Card } from "./game/gameEngine.ts";
import type { TFn } from "@/lib/i18n";
import type { TranslationKey } from "@/shared/i18n";

// Only the ranks whose spoken word differs from the glyph printed on the card.
// Numbers speak as themselves.
const RANK_SPOKEN_KEYS: Record<string, TranslationKey> = {
  A: "cards.rankAce",
  J: "cards.rankJack",
  Q: "cards.rankQueen",
  K: "cards.rankKing",
};

const RANK_PLURAL_KEYS: Record<string, TranslationKey> = {
  A: "cards.rankAces",
  J: "cards.rankJacks",
  Q: "cards.rankQueens",
  K: "cards.rankKings",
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

/** The rank as several cards of it are named: "Jacks", "8s". */
export function rankSpokenPlural(rank: string, t: TFn): string {
  const key = RANK_PLURAL_KEYS[rank];
  return key ? t(key) : t("cards.rankNumberPlural", { rank });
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
  if (card.isJoker) return jokerName(card, t);
  return t("cards.nameFormat", {
    rank: rankSpokenName(card.rank, t),
    suit: suitSpokenName(card.suit, t),
  });
}

function jokerName(card: Card, t: TFn): string {
  return t(card.rank === "joker_colored" ? "cardView.jokerColored" : "cardView.jokerBlack");
}

/**
 * A card's rank as copy writes it: "7", "A". The face's "JKR" is an index printed on the card,
 * not a word, so a Joker is written by its name.
 */
export function cardRankText(card: Card, t: TFn): string {
  return card.isJoker ? jokerName(card, t) : getCardDisplayRank(card.rank);
}

/** A card as copy writes it: "7♥", or a Joker's name. */
export function cardText(card: Card, t: TFn): string {
  return card.isJoker ? jokerName(card, t) : `${getCardDisplayRank(card.rank)}${getSuitSymbol(card.suit)}`;
}
