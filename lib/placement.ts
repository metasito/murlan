// Where a seat finished, as the app draws it: the podium colour and the words
// on the badge.
import { Colors } from "./theme";
import type { TranslationKey } from "../shared/i18n.ts";

const PLACEMENT_COLORS = [
  Colors.podiumGold,
  Colors.podiumSilver,
  Colors.podiumBronze,
  Colors.textMuted,
];

/** 1-based, as `round_history.placement` and the engine's finishingOrder state it. */
export function placementColor(placement: number): string {
  return PLACEMENT_COLORS[placement - 1] ?? Colors.textMuted;
}

const POSITION_LABEL_KEYS: TranslationKey[] = [
  "result.position1",
  "result.position2",
  "result.position3",
  "result.position4",
];

/** The badge's own words, or null past the four the copy names. */
export function positionLabelKey(placement: number): TranslationKey | null {
  return POSITION_LABEL_KEYS[placement - 1] ?? null;
}

/** The ordinal a sentence names a place by; a table seats no more than the four the copy names. */
export function positionLabel(placement: number, t: (key: TranslationKey) => string): string {
  return t(positionLabelKey(placement) ?? "result.position4");
}
