import type { GameMode } from "@/lib/game/gameEngine";
import type { TranslationKey } from "@/lib/i18n";

export interface QuickMode {
  maxPlayers: number;
  gameMode: GameMode;
  label: TranslationKey;
  desc: TranslationKey;
}

/** The four tables a match is looked for at. The first letter is how many sit at it. */
export const QUICK_MODES = {
  "2": { maxPlayers: 2, gameMode: "free_for_all", label: "quickmatch.mode2Label", desc: "quickmatch.mode1v1Desc" },
  "3": { maxPlayers: 3, gameMode: "free_for_all", label: "quickmatch.modeTrioLabel", desc: "quickmatch.modeTrioDesc" },
  "4": { maxPlayers: 4, gameMode: "free_for_all", label: "quickmatch.mode4FreeLabel", desc: "quickmatch.mode4FreeDesc" },
  "4t": { maxPlayers: 4, gameMode: "teams", label: "quickmatch.mode2v2Label", desc: "quickmatch.mode2v2Desc" },
} as const satisfies Record<string, QuickMode>;

export type QuickModeId = keyof typeof QUICK_MODES;
export const QUICK_MODE_IDS = ["2", "3", "4", "4t"] as const satisfies readonly QuickModeId[];
export const FIRST_QUICK_MODE: QuickModeId = "4";

/** Which of them a table set on this phone is. */
export const quickModeOf = (count: number, gameMode: GameMode): QuickModeId => QUICK_MODE_IDS.find((id) => QUICK_MODES[id].maxPlayers === count && QUICK_MODES[id].gameMode === gameMode) ?? FIRST_QUICK_MODE;
