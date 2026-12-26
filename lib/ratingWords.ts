import type { RatingDto } from "../shared/http.ts";
import type { TFn, TnFn } from "./i18n.ts";
import { opening } from "./relativeTime.ts";
import { formatSeason, provisionalLeft } from "./game/rating.ts";

/** What is said beside a rating: the season it is of, how many rounds stand behind it or are still wanted, the same in as few words as stand under a name, and all of it aloud. */
export function ratingWords(rating: RatingDto, t: TFn, tn: TnFn): { season: string; rounds: string; short: string; spoken: string } {
  const month = formatSeason(rating.season, t);
  const left = provisionalLeft(rating);
  const rounds = left === undefined ? t("ladder.roundsLabel", { n: rating.rounds }) : tn("ladder.provisional", left);
  return { season: opening(month), rounds, short: left === undefined ? rounds : t("ladder.provisionalShort"), spoken: `${t("ladder.ratingLabel")}: ${rating.rating}. ${t("ladder.seasonOfMonth", { month })}. ${rounds}` };
}
