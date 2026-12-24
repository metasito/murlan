import { BOT_PERSONALITIES } from "../../lib/game/botPersonalities.ts";
import type { BotDifficulty } from "../../lib/game/gameEngine.ts";
import { FigureMedals } from "../../lib/tokens.ts";

/** The three hats there are. */
export type Hat = "crown" | "horns" | "nightcap";

export interface Figure {
  hat: Hat;
  /** A bot looks out of a visor, a person has a bare face. */
  who: "bot" | "person";
  /** The medal it stands out of, from its lit top to its foot. */
  medal: readonly [string, string];
}

/** The name of the jester who keeps every empty place and every dead end. */
export const JESTER = "Murlan";
const MASTER: Figure = { hat: "crown", who: "bot", medal: FigureMedals[1] };

const HATS: readonly Hat[] = ["crown", "horns", "nightcap"];
/** Between two bots' first colours, so the three a table opens with differ in colour as well as in hat. */
const BOT_MEDAL_STEP = 2;

/** FNV-1a. */
function hashOf(text: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 0x01000193) >>> 0;
  return hash;
}

const BOTS = new Map(
  BOT_PERSONALITIES.flatMap((bot, tier) => [bot.name, ...bot.aliases].map((name, i): [string, { tier: number; look: Figure }] => [
    name,
    { tier, look: { hat: HATS[tier], who: "bot", medal: FigureMedals[(tier * BOT_MEDAL_STEP + i) % FigureMedals.length] } },
  ]))
);

/**
 * The one figure a player is drawn as wherever they stand alone. It is found by name because a name is all that
 * a seat, an invitation, a replay and a row of the ranking have in common: a table's player ids are its seats.
 * Everyone at one table together is `figuresAt`.
 */
export function figureOf(name: string): Figure {
  if (name === JESTER) return MASTER;
  const bot = BOTS.get(name);
  if (bot) return bot.look;
  const pick = hashOf(name.trim().toLowerCase()) % (HATS.length * FigureMedals.length);
  return { hat: HATS[pick % HATS.length], who: "person", medal: FigureMedals[Math.floor(pick / HATS.length)] };
}

const PLAYS = new Map(BOT_PERSONALITIES.flatMap(({ name, aliases, difficulty }) => [name, ...aliases].map((called): [string, BotDifficulty] => [called, difficulty])));
/** How well the bot of this name plays, which is how it looks at you; nothing for a person. */
export const botDifficultyOf = (name: string): BotDifficulty | undefined => PLAYS.get(name);

/** Where each seat's portrait stands when partners are shown side by side; at the table, and in every other row, seats stand in their own order. */
export const TEAM_SLOTS = [0, 2, 1, 3] as const;

/** Where on the ring of colours a bot of each tier stands, counted from the first person's own: two sets with nothing in common. */
const RINGS = [[1, 5, 3], [2, 0, 4]] as const;

/**
 * Everyone at one table, in the order of their seats: the one answer of its room, its table, its podium and its
 * result, whoever looks and however the seats are laid out. A person is always `figureOf`. The bots take the hats
 * in turn, those nobody wears first, so no two of them are alike while there are hats enough. A bot's hat comes from its
 * place among the bots and its colour from how well it plays, so one bot changing hands changes no other seat.
 */
export function figuresAt(names: readonly string[]): Figure[] {
  const alone = names.map(figureOf);
  const people = alone.filter(({ who }) => who === "person");
  const wearing = (hat: Hat) => people.filter((person) => person.hat === hat);
  const free = [...HATS].sort((one, other) => wearing(one).length - wearing(other).length);
  const from = people.length === 0 ? 0 : FigureMedals.findIndex((medal) => medal === people[0].medal);
  let bots = 0;
  return alone.map((look, seat) => {
    const bot = BOTS.get(names[seat]);
    if (!bot) return look;
    const hat = free[bots % HATS.length];
    const ring = RINGS[Math.floor(bots / HATS.length) % RINGS.length];
    bots++;
    const medals = ring.map((_, step) => FigureMedals[(from + ring[(bot.tier + step) % ring.length]) % FigureMedals.length]);
    return { hat, who: "bot", medal: medals.find((medal) => !wearing(hat).some((person) => person.medal === medal)) ?? medals[0] };
  });
}
