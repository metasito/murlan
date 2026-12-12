import { t, tn } from "@/lib/i18n";
import type { AwaySummary } from "@/shared/protocol";
import type { NotificationData } from "./NotificationContext";

/** What a seat reclaimed from a bot is told: only what changed, each change a short clause. */
export function awaySummaryNotice({ cards, rounds, points }: AwaySummary): NotificationData {
  const changes = [
    points > 0 && t("onlineGame.awayPoints", { points }),
    cards > 0 && tn("onlineGame.awayCards", cards),
    rounds > 0 && tn("onlineGame.awayRounds", rounds),
  ].filter((change) => change !== false);
  return { type: "game_info", title: t("onlineGame.awayTitle"), message: changes.join(" · ") };
}
