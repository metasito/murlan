import type { AwaySummary } from "../shared/protocol.ts";
import type { TranslationKey, TranslationParams } from "../shared/i18n.ts";
import type { PluralBase } from "./i18n.ts";

/** The banner's message for what changed at a reclaimed seat: its non-zero parts, in one line. */
export function awayMessage(
  { cards, rounds, points }: AwaySummary,
  t: (key: TranslationKey, params?: TranslationParams) => string,
  tn: (base: PluralBase, count: number) => string
): string {
  return [
    points > 0 && t("onlineGame.awayPoints", { points }),
    cards > 0 && tn("onlineGame.awayCards", cards),
    rounds > 0 && tn("onlineGame.awayRounds", rounds),
  ]
    .filter((change) => change !== false)
    .join(" · ");
}
