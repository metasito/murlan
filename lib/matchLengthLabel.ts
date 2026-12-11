import type { MatchLength } from "./game/gameEngine.ts";
import type { TranslationKey } from "../shared/i18n.ts";

/** The format chip's title: what the picker shows and what a spec presses. */
export const MATCH_LENGTH_TITLE: Record<MatchLength, TranslationKey> = {
  match: "lobby.formatMatch",
  short: "lobby.formatShort",
  single: "lobby.formatSingle",
};
