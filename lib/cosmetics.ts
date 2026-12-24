// The player's card back and table felt.
//
// Deliberately a *local* preference, stored with sound and language in
// SettingsContext rather than in a `user_cosmetics` table. Nothing here is
// visible to anyone else — every card back on a table is drawn the same way
// for the player looking at it — so there is no server state to be
// authoritative about. If cosmetics ever become unlockable, the entitlement is
// what needs a table; the choice still would not.
//
// Loads under `node --test` — docs/agents/checks.md, "Node's TypeScript loader".
import { useSyncExternalStore } from "react";
import { CardBacks, FeltGradients } from "./tokens.ts";
import type { TranslationKey } from "../shared/i18n.ts";

export type CardBackId = keyof typeof CardBacks;
export type TableFeltId = keyof typeof FeltGradients;

/** The cloth of one phone passed round, which only that way to play lays. */
const MODES_OWN: TableFeltId = "petrolio";

/** Picker order: the default card back first; the felts follow "as the mode", which is no felt of its own. */
export const CARD_BACK_IDS = Object.keys(CardBacks) as CardBackId[];
export const TABLE_FELT_IDS = (Object.keys(FeltGradients) as TableFeltId[]).filter((id) => id !== MODES_OWN);

export const DEFAULT_CARD_BACK: CardBackId = "smeraldo";

export function isCardBackId(value: unknown): value is CardBackId {
  return typeof value === "string" && value in CardBacks;
}

export function isTableFeltId(value: unknown): value is TableFeltId {
  return typeof value === "string" && value in FeltGradients;
}

/** Always resolves: an unknown or absent id falls back to the default. */
export function cardBackId(id: string | undefined): CardBackId {
  return isCardBackId(id) ? id : DEFAULT_CARD_BACK;
}

export function getCardBack(id: string | undefined) {
  return CardBacks[cardBackId(id)];
}

export function cardBackNameKey(id: CardBackId): TranslationKey {
  return `cosmetics.back.${id}` as TranslationKey;
}

export function tableFeltNameKey(id: TableFeltId): TranslationKey {
  return `cosmetics.felt.${id}` as TranslationKey;
}

// ─── The live choice ──────────────────────────────────────────────────────────
//
// Module-level rather than a React context, for the same reason
// setMotionPreference is: SettingsProvider pushes the value in, and CardView —
// which renders up to fifty-four times on a table — reads it without importing
// the context, which would drag the audio engine into every consumer of a card.

let currentCardBack: CardBackId = DEFAULT_CARD_BACK;
let chosenCloth: TableFeltId | null = null;
const listeners = new Set<() => void>();

export function setCosmetics(cardBack: CardBackId, cloth: TableFeltId | null): void {
  if (cardBack === currentCardBack && cloth === chosenCloth) return;
  currentCardBack = cardBack;
  chosenCloth = cloth;
  listeners.forEach((fn) => fn());
}

function subscribe(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

const readCardBack = () => currentCardBack;
const readChosenCloth = () => chosenCloth;

/** The card back the player chose. */
export function useCardBackId(): CardBackId {
  return useSyncExternalStore(subscribe, readCardBack, readCardBack);
}

/** The felt the player chose, null while the table follows the mode: `useCloth` is what lies on it. */
export function useChosenCloth(): TableFeltId | null {
  return useSyncExternalStore(subscribe, readChosenCloth, readChosenCloth);
}
