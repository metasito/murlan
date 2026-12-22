import type { GameMode } from "./game/gameEngine.ts";
import type { TFn } from "./i18n.ts";

export function modeLabel(mode: GameMode, t: TFn): string {
  return t(mode === "teams" ? "term.mode.teams" : "term.mode.freeForAll");
}

/** The mode in one word, for a row that has no room for its name; what is spoken keeps the name. */
export function shortModeLabel(mode: GameMode, t: TFn): string {
  return t(mode === "teams" ? "term.mode.teams" : "term.mode.freeForAllShort");
}
