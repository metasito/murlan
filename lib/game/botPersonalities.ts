// Named bot opponents. A personality is a preset over the engine's existing
// strategy tier plus two knobs that re-rank an already-legal candidate list —
// it never changes what is legal, which stays entirely in getAllValidPlays.
//
// Loads under `node --test` — docs/agents/checks.md, "Node's TypeScript loader".
import type { BotDifficulty } from "./gameEngine.ts";
import type { TranslationKey } from "../../shared/i18n.ts";

export type BotPersonalityId = "luan" | "besnik" | "gent";

export interface BotPersonality {
  id: BotPersonalityId;
  /** A person's name, deliberately not translated — it reads the same in every locale. */
  name: string;
  /** Same-tier names handed out after `name` when a table seats several of this personality. */
  aliases: readonly string[];
  /** Which of the engine's strategy tiers this personality plays on. */
  difficulty: BotDifficulty;
  /** 0–1. How readily it spends a 2, a joker or a bomb, and how rarely it passes. */
  aggression: number;
  /** 0–1. How often it takes a same-shape play that is legal but not the best one. */
  unpredictability: number;
}

/**
 * Exactly three, one per BotDifficulty tier (#904) — a difficulty ladder needs
 * a worse policy at each step, which lib/game/gameEngine.ts's tiers already are
 * (only "hard" keeps its bombs and straights whole, and bombs in the
 * endgame), not the same policy with aggression/unpredictability turned down.
 */
export const BOT_PERSONALITIES: readonly BotPersonality[] = [
  { id: "luan", name: "Luan", aliases: ["Arben", "Dorian", "Eli"], difficulty: "easy", aggression: 0.5, unpredictability: 0.45 },
  { id: "besnik", name: "Besnik", aliases: ["Marko", "Ilir", "Dario"], difficulty: "medium", aggression: 0.8, unpredictability: 0.2 },
  { id: "gent", name: "Gent", aliases: ["Leon", "Alban", "Enzo"], difficulty: "hard", aggression: 0.85, unpredictability: 0.05 },
] as const;

export const DEFAULT_BOT_PERSONALITY: BotPersonalityId = "besnik";

const BY_ID = new Map<string, BotPersonality>(BOT_PERSONALITIES.map((p) => [p.id, p]));

export function isBotPersonalityId(value: unknown): value is BotPersonalityId {
  return typeof value === "string" && BY_ID.has(value);
}

/** Always resolves: an unknown or absent id falls back to the default personality. */
export function getBotPersonality(id: string | undefined): BotPersonality {
  return (id && BY_ID.get(id)) || BY_ID.get(DEFAULT_BOT_PERSONALITY)!;
}

/** Who comes to the empty places, and how they play. */
export const botIntro = (id: BotPersonalityId, blurb: string): string => `${getBotPersonality(id).name}: ${blurb[0].toLowerCase()}${blurb.slice(1)}`;

/** The one-line play-style description shown next to the name when picking. */
export function botBlurbKey(id: BotPersonalityId): TranslationKey {
  return `bot.${id}Blurb` as TranslationKey;
}

const DIFFICULTY_LABEL_KEY: Record<BotDifficulty, TranslationKey> = {
  easy: "bot.difficultyEasy",
  medium: "bot.difficultyNormal",
  hard: "bot.difficultyHard",
};

/** The Easy/Normal/Hard label for a personality's engine tier. */
export function difficultyLabelKey(difficulty: BotDifficulty): TranslationKey {
  return DIFFICULTY_LABEL_KEY[difficulty];
}

/**
 * Display names for a set of bot seats. Seats on one personality take its names in turn, so every
 * name on a table is of the tier it plays at; a number goes on only once those names run out.
 */
export function botSeatNames(ids: BotPersonalityId[]): string[] {
  const taken = new Map<BotPersonalityId, number>();
  return ids.map((id) => {
    const { name, aliases } = getBotPersonality(id);
    const pool = [name, ...aliases];
    const k = taken.get(id) ?? 0;
    taken.set(id, k + 1);
    return k < pool.length ? pool[k]! : `${pool[k % pool.length]} ${Math.floor(k / pool.length) + 1}`;
  });
}
