import type { GameMode } from "./game/gameEngine.ts";
import type { TFn } from "./i18n.ts";

export function modeLabel(mode: GameMode, t: TFn): string {
  return t(mode === "teams" ? "term.mode.teams" : "term.mode.freeForAll");
}
