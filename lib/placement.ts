// Where a seat finished, as the app draws it: the podium colour and the words
// on the badge.
import { Colors, PodiumMetal } from "./theme";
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

const PLACEMENT_METALS = [PodiumMetal.gold, PodiumMetal.silver, PodiumMetal.bronze] as const;

/** What one of the first three places is struck in, or null past them. */
export function podiumMetal(place: number): (typeof PLACEMENT_METALS)[number] | null {
  return PLACEMENT_METALS[place - 1] ?? null;
}

/** What a seat's medal is struck in, or null past the podium and for the last of `seats`. */
export function placementMetal(placement: number, seats: number): (typeof PLACEMENT_METALS)[number] | null {
  return placement < seats ? podiumMetal(placement) : null;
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
