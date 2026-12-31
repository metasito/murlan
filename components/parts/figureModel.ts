import { BOT_PERSONALITIES } from "../../lib/game/botPersonalities.ts";
import type { BotDifficulty } from "../../lib/game/gameEngine.ts";
import { FigureMedals } from "../../lib/tokens.ts";
import { FIGURE_COUNT, FIGURE_HATS } from "../../shared/figure.ts";

export type Hat = "crown" | "horns" | "nightcap" | "cone" | "topper";

export interface Figure {
  hat: Hat;
  /** A bot looks out of a visor, a person has a bare face. */
  who: "bot" | "person";
  /** The medal it stands out of, from its lit top to its foot. */
  medal: readonly [string, string];
}

/** Nobody's name, which draws the jester who keeps every empty place and every dead end. */
export const JESTER = "";
const MASTER: Figure = { hat: "crown", who: "bot", medal: FigureMedals[1] };

const HATS: readonly Hat[] = ["crown", "horns", "nightcap", "cone", "topper"];

/** The figures people chose, by `calledAs`: what the server says of each name it sends (`lib/chosenFigures.ts`). */
export type Chosen = ReadonlyMap<string, number>;
export const NONE_CHOSEN: Chosen = new Map();
/** One name, however it is spaced or cased. */
export const calledAs = (name: string): string => name.trim().toLowerCase();

/** FNV-1a. */
function hashOf(text: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 0x01000193) >>> 0;
  return hash;
}

/** Which of the bots' three levels each of their names belongs to. */
const TIER = new Map(BOT_PERSONALITIES.flatMap((bot, tier) => [bot.name, ...bot.aliases].map((name): [string, number] => [name, tier])));
const TIER_OF_STRANGER = 1;

/** One at a table as their seat describes them; a bot plays a `vacated` person's hand. */
export interface AtTable {
  name: string;
  type: "human" | "bot";
  vacated?: boolean;
  /** One of several on one phone, whose figure is their seat's: none of them has one of their own. */
  guest?: boolean;
}
export const guestAt = (name: string): AtTable => ({ name, type: "human", guest: true });
/** Where on the ring of colours each guest stands, whose hats go round in the order of `HATS`. */
const GUESTS = [1, 3, 5, 0] as const;

/**
 * The one figure a person is drawn as wherever they stand alone, found by their name because that is all an
 * invitation, a friend and a row of the ranking have in common. Never a bot's, whatever the name: a person may
 * take a bot's. The one they chose, or else the one their name draws. Everyone at one table together is `figuresAt`.
 */
export function figureOf(name: string, chosen: Chosen): Figure {
  return name === JESTER ? MASTER : figureAt(chosen.get(calledAs(name)) ?? drawnBy(name));
}
/** The number of the figure a name draws. */
export const drawnBy = (name: string): number => hashOf(calledAs(name)) % FIGURE_COUNT;
export function figureAt(pick: number): Figure {
  return { hat: HATS[pick % FIGURE_HATS], who: "person", medal: FigureMedals[Math.floor(pick / FIGURE_HATS)] };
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
 * result, whoever looks and however the seats are laid out. A person is always `figureOf`, a guest their seat's, and either once a bot plays for them the same behind a bot's visor. The bots take the hats
 * in turn, those nobody wears first, so no two of them are alike while there are hats enough. A bot's hat comes from its
 * place among the bots and its colour from how well it plays, so one bot changing hands changes no other seat.
 */
export function figuresAt(seats: readonly AtTable[], chosen: Chosen): Figure[] {
  const alone = seats.map(({ name, guest }, seat): Figure => (guest ? { hat: HATS[seat % HATS.length], who: "person", medal: FigureMedals[GUESTS[seat % GUESTS.length]] } : figureOf(name, chosen)));
  const people = alone.filter((_, seat) => seats[seat].type !== "bot");
  const wearing = (hat: Hat) => people.filter((person) => person.hat === hat);
  const free = [...HATS].sort((one, other) => wearing(one).length - wearing(other).length);
  const from = people.length === 0 ? 0 : FigureMedals.findIndex((medal) => medal === people[0].medal);
  let bots = 0;
  return alone.map((look, seat) => {
    const { name, type, vacated } = seats[seat];
    if (type !== "bot") return vacated ? { ...look, who: "bot" } : look;
    const tier = TIER.get(name) ?? TIER_OF_STRANGER;
    const hat = free[bots % HATS.length];
    const ring = RINGS[Math.floor(bots / HATS.length) % RINGS.length];
    bots++;
    const medals = ring.map((_, step) => FigureMedals[(from + ring[(tier + step) % ring.length]) % FigureMedals.length]);
    return { hat, who: "bot", medal: medals.find((medal) => !wearing(hat).some((person) => person.medal === medal)) ?? medals[0] };
  });
}
