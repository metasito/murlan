import { getCardDisplayRank, getSuitSymbol, type Card, type CombinationType, type TableDemand } from "../game/gameEngine.ts";
import { cardSpokenName } from "../cardNames.ts";
import type { TFn, TranslationKey } from "../i18n.ts";
import type { PlayButtonLabel } from "./stagedPlay.ts";

/**
 * The translation boundary for why a play is refused. Total, so a new reason
 * cannot reach a screen reader without a sentence of its own.
 */
export const PLAY_SPOKEN_KEYS: Record<PlayButtonLabel, TranslationKey> = {
  play: "gameTable.playA11ySpokenNothingSelected",
  notACombination: "gameTable.playA11ySpokenInvalid",
  needsStartCard: "gameTable.playA11ySpokenStartCard",
  royalUnbeatable: "gameTable.playA11ySpokenRoyalUnbeatable",
  bombOnly: "gameTable.playA11ySpokenBombOnly",
  wrongType: "gameTable.playA11ySpokenWrongType",
  wrongLength: "gameTable.playA11ySpokenWrongLength",
  tooLow: "gameTable.playA11ySpokenTooLow",
};

/** What a play here takes, in the few words a key has room for; null where the choice may still become one. */
export function playNeedLabel(refusal: PlayButtonLabel, demand: TableDemand, t: TFn): string | null {
  const toBeat = demand.toBeat;
  const card = demand.mustInclude;
  switch (refusal) {
    case "play":
      return null;
    case "needsStartCard":
      return t("gameTable.need.card", { card: card ? `${getCardDisplayRank(card.rank)}${getSuitSymbol(card.suit)}` : "" });
    case "wrongType":
    case "notACombination":
      return toBeat && t(NEED_TYPE[toBeat.type]);
    case "wrongLength":
      return t("gameTable.need.length", { n: toBeat?.cards.length ?? 0 });
    case "tooLow":
      return t("gameTable.need.higher");
    case "bombOnly":
      return t("gameTable.need.bomb");
    case "royalUnbeatable":
      return t("gameTable.need.royal");
  }
}

const NEED_TYPE = {
  single: "gameTable.need.single",
  pair: "gameTable.need.pair",
  triple: "gameTable.need.triple",
  straight: "gameTable.need.straight",
  bomb: "gameTable.need.bomb",
  royal_straight: "gameTable.need.royal",
} as const satisfies Record<CombinationType, TranslationKey>;

/** Why PASSA refuses a press: the viewer leads, so passing is not allowed. */
export function passRefusalLabel(t: TFn): string {
  return t("gameTable.passLeadHint");
}

/**
 * Why GIOCA is dim, as a sentence: what the screen reader speaks and what the
 * toast shows when the refusal is tapped.
 *
 * Only the start-card reason reads the card. At 2 players the opening card can
 * be the fallback "lowest dealt card" rather than the 3♠ (docs/product/GAME-RULES.md §4).
 */
export function playRefusalLabel(
  play: {
    refusal: PlayButtonLabel;
    isMyTurn: boolean;
    isFinished: boolean;
    openingCard: Card | null;
  },
  t: TFn
): string {
  const key = !play.isMyTurn
    ? "gameTable.playA11ySpokenNotYourTurn"
    : play.isFinished
      ? "gameTable.playA11ySpokenYouAreDone"
      : PLAY_SPOKEN_KEYS[play.refusal];
  const card = play.openingCard;
  return t(key, {
    rank: card ? getCardDisplayRank(card.rank) : "",
    suit: card ? getSuitSymbol(card.suit) : "",
    card: card ? cardSpokenName(card, t) : "",
  });
}
