import { BOT_PERSONALITIES, type BotPersonalityId } from "../lib/game/botPersonalities.ts";
import { FigureMedals } from "../lib/tokens.ts";

/** The three figures there are, called by their hats. */
export type Hat = "crown" | "horns" | "nightcap";

export interface Figure {
  hat: Hat;
  /** The medal it stands out of, from its lit top to its foot. */
  medal: readonly [string, string];
}

/** The name of the jester who keeps every empty place and every dead end. */
export const JESTER = "Murlan";

const HATS: readonly Hat[] = ["crown", "horns", "nightcap"];
const BOT_HAT: Record<BotPersonalityId, Hat> = { luan: "crown", besnik: "horns", gent: "nightcap" };
/** Between two bots' first colours, so the three a table opens with differ in colour as well as in hat. */
const BOT_MEDAL_STEP = 2;

/** FNV-1a. */
function hashOf(text: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 0x01000193) >>> 0;
  return hash;
}

const BOTS = new Map<string, Figure>(
  BOT_PERSONALITIES.flatMap((bot, tier) =>
    [bot.name, ...bot.aliases].map((name, i): [string, Figure] => [
      name,
      { hat: BOT_HAT[bot.id], medal: FigureMedals[(tier * BOT_MEDAL_STEP + i) % FigureMedals.length] },
    ])
  )
);

/**
 * The one figure a player is drawn as, on every screen. It is found by name because a name is all that
 * a seat, an invitation, a replay and a row of the ranking have in common: a table's player ids are its seats.
 */
export function figureOf(name: string): Figure {
  const bot = BOTS.get(name);
  if (bot) return bot;
  const pick = hashOf(name.trim().toLowerCase()) % (HATS.length * FigureMedals.length);
  return { hat: HATS[pick % HATS.length], medal: FigureMedals[Math.floor(pick / HATS.length)] };
}
