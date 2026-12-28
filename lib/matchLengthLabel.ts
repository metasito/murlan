import { firstTargetFor, MATCH_LENGTHS, type MatchLength } from "./game/gameEngine.ts";
import type { TFn } from "./i18n";
import type { TranslationKey } from "../shared/i18n.ts";

/** The format chip's title: what the picker shows and what a spec presses. */
export const MATCH_LENGTH_TITLE: Record<MatchLength, TranslationKey> = {
  match: "lobby.formatMatch",
  short: "lobby.formatShort",
  single: "lobby.formatSingle",
};

/** The same in a key too narrow for the title. */
const MATCH_LENGTH_BRIEF: Partial<Record<MatchLength, TranslationKey>> = {
  short: "lobby.formatShortBrief",
  single: "lobby.formatSingleBrief",
};

/** What the key that begins it says. */
export const MATCH_LENGTH_START: Record<MatchLength, TranslationKey> = {
  match: "lobby.start",
  short: "lobby.start",
  single: "lobby.startRound",
};

/** The picker's options at a table of `seats`. */
export const matchLengthOptions = (seats: number, t: TFn) =>
  MATCH_LENGTHS.map((length) => {
    const label = t(MATCH_LENGTH_TITLE[length]);
    const brief = MATCH_LENGTH_BRIEF[length];
    return { value: length, label, short: brief && t(brief), a11yLabel: t("lobby.formatA11yLabel", { format: label, detail: matchLengthDetail(length, seats, t) }) };
  });

/** What a match of that length is played to. */
export function matchLengthDetail(length: MatchLength, seats: number, t: TFn): string {
  return length === "single" ? t("lobby.formatSingleSub") : t("lobby.formatMatchSub", { target: firstTargetFor(seats, length) });
}
