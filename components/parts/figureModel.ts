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

/** What a hat out of place costs, dearest first: an uneven spread, two alike side by side, somebody else out of their own. */
const COST = { uneven: 100, beside: 30, own: 5, noCrown: 1 };

/** Where each seat's portrait stands when partners are shown side by side; at the table, and in every other row, seats stand in their own order. */
export const TEAM_SLOTS = [0, 2, 1, 3] as const;

/** Whose portraits stand next to each other: round a table the last is beside the first, in two teams nobody is. */
const besideAt = (count: number, teams: boolean): [number, number][] =>
  teams && count === TEAM_SLOTS.length
    ? TEAM_SLOTS.slice(1).map((slot, i) => [TEAM_SLOTS[i], slot])
    : Array.from({ length: count > 1 ? count : 0 }, (_, seat) => [seat, (seat + 1) % count]);

function hatsCost(hats: readonly Hat[], own: readonly (Hat | null)[], me: number, beside: readonly [number, number][]): number {
  let cost = 0;
  for (const hat of HATS) cost += COST.uneven * hats.filter((worn) => worn === hat).length ** 2;
  hats.forEach((hat, seat) => {
    const its = own[seat];
    if (its && its !== hat) cost += seat === me ? Infinity : COST.own;
  });
  for (const [one, other] of beside) if (hats[one] === hats[other]) cost += COST.beside;
  if (!hats.some((hat, seat) => hat === "crown" && own[seat] === null)) cost += COST.noCrown;
  return cost;
}

function hatsAt(own: readonly (Hat | null)[], me: number, teams: boolean): Hat[] {
  const beside = besideAt(own.length, teams);
  let best: Hat[] = [];
  let least = Infinity;
  for (let n = 0; n < HATS.length ** own.length; n++) {
    const hats = own.map((_, seat) => HATS[Math.floor(n / HATS.length ** (own.length - 1 - seat)) % HATS.length]);
    const cost = hatsCost(hats, own, me, beside);
    if (cost < least) [best, least] = [hats, cost];
  }
  return best;
}

/** Where on the ring of colours a bot of each tier stands, counted from the first person's own: two sets with nothing in common. */
const RINGS = [[1, 5, 3], [2, 0, 4]] as const;

/**
 * Everyone at one table, in the order of their seats: the hats spread as evenly as they can be round `me`, who
 * keeps their own look; the other people keep theirs where that allows it, and the bots give way. A bot's hat comes
 * from its seat and its colour from how well it plays, so one bot changing hands changes no other seat.
 */
export function figuresAt(names: readonly string[], me = 0, teams = false): Figure[] {
  const alone = names.map(figureOf);
  const hats = hatsAt(alone.map(({ who, hat }) => (who === "person" ? hat : null)), me, teams);
  const colour = (medal: Figure["medal"]) => FigureMedals.findIndex((one) => one === medal);
  const taken = alone.map(({ who, medal }, seat) => (who === "person" ? { hat: hats[seat], medal } : null));
  taken.forEach((person, seat) => {
    const twin = person && taken.find((other, at) => other && (at < seat || at === me) && at !== seat && other.hat === person.hat && other.medal === person.medal);
    if (twin && seat !== me) person.medal = FigureMedals[(colour(twin.medal) + 1) % FigureMedals.length];
  });
  const from = Math.max(0, colour((taken[me] ?? taken.find((one) => one !== null))?.medal ?? FigureMedals[0]));
  return alone.map((look, seat) => {
    const hat = hats[seat];
    const bot = BOTS.get(names[seat]);
    if (!bot) return { ...look, hat, medal: taken[seat]?.medal ?? look.medal };
    const before = names.slice(0, seat).filter((name, other) => BOTS.has(name) && hats[other] === hat).length;
    const ring = RINGS[before % RINGS.length];
    const free = ring.map((_, step) => FigureMedals[(from + ring[(bot.tier + step) % ring.length]) % FigureMedals.length]);
    return { hat, who: "bot", medal: free.find((medal) => !taken.some((person) => person?.hat === hat && person.medal === medal)) ?? free[0] };
  });
}
