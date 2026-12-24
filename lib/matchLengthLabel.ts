import { firstTargetFor, type MatchLength } from "./game/gameEngine.ts";
import type { TFn } from "./i18n";
import type { TranslationKey } from "../shared/i18n.ts";

/** The format chip's title: what the picker shows and what a spec presses. */
export const MATCH_LENGTH_TITLE: Record<MatchLength, TranslationKey> = {
  match: "lobby.formatMatch",
  short: "lobby.formatShort",
  single: "lobby.formatSingle",
};

/** What a match of that length is played to. */
export function matchLengthDetail(length: MatchLength, seats: number, t: TFn): string {
  return length === "single" ? t("lobby.formatSingleSub") : t("lobby.formatMatchSub", { target: firstTargetFor(seats, length) });
}
