// The engine's `GameState` as a stored document reads back: `active_games` on the server, the
// offline save on the device. The wire's sanitized state is `shared/protocol.ts`'s, tolerant on
// purpose; this one is exact, because a state that parses here is handed straight to the engine.
import { z } from "./zod.ts";
import { isBotPersonalityId, type BotPersonalityId } from "../lib/game/botPersonalities.ts";
import {
  COMBINATION_TYPES,
  DECK_BY_STRENGTH,
  MATCH_LENGTHS,
  RANK_ORDER,
  RANK_SLOTS,
  SUITS,
  exchangeIsSatisfiable,
  type GameMode,
  type GameState,
  type MatchLength,
} from "../lib/game/gameEngine.ts";

export const UNSATISFIABLE_EXCHANGE = "an open exchange nobody can give back from";

export const seat = z.int().check(z.nonnegative());

const card = z.object({
  id: z.string(),
  suit: z.nullable(z.enum(SUITS)),
  rank: z.enum(RANK_ORDER),
  isJoker: z.boolean(),
});

const player = z.object({
  id: z.string(),
  name: z.string(),
  hand: z.array(card),
  type: z.enum(["human", "bot"]),
  personality: z.optional(z.custom<BotPersonalityId>(isBotPersonalityId, "an unknown bot personality")),
  team: z.optional(z.enum(["A", "B"])),
  finishPosition: z.optional(z.int()),
});

export const combination = z.object({
  type: z.enum(COMBINATION_TYPES),
  cards: z.array(card),
  strength: z.number(),
});

const seq = z.int().check(z.nonnegative());

export const lastMove = z.union([
  z.object({ seq: z.literal(0), kind: z.literal("deal") }),
  z.object({ seq, kind: z.literal("play"), seat }),
  z.object({ seq, kind: z.literal("pass"), seat, closedTrick: z.boolean() }),
  z.object({ seq, kind: z.literal("giveback"), seat }),
]);

export const gameModeSchema = z.enum(["free_for_all", "teams"]);
export const matchLengthSchema = z.enum(MATCH_LENGTHS);

const playedRanksSchema = z
  .array(z.int().check(z.nonnegative()))
  .check(
    z.length(RANK_SLOTS, `a played-rank tally of other than ${RANK_SLOTS} ranks`),
    z.refine((tally) => tally.every((n, i) => n <= DECK_BY_STRENGTH[i]), "more of a rank played than the deck holds")
  );

function repeatedCard(state: GameState): string | undefined {
  const seen = new Set<string>();
  const held = state.players.flatMap((p) => p.hand).concat(state.lastPlayedCombination?.cards ?? []);
  return held.find(({ id }) => seen.size === seen.add(id).size)?.id;
}

const gameStateSchema = z
  .object({
    players: z.array(player).check(z.minLength(1, "no players")),
    currentTurnIndex: z.int(),
    lastPlayedCombination: z.nullable(combination),
    lastPlayedBy: z.int(),
    passCount: z.int().check(z.nonnegative()),
    gameMode: gameModeSchema,
    roundOver: z.boolean(),
    finishingOrder: z.array(z.string()),
    openingCard: z.nullable(card),
    startReason: z.optional(
      z.object({
        type: z.enum(["start_card", "lost_round", "won_no_exchange"]),
        card: z.optional(card),
        playerIdx: seat,
      })
    ),
    exchangePhase: z.optional(
      z.discriminatedUnion("kind", [
        z.object({ kind: z.literal("twoJokers"), winnerIdx: seat, loserIdx: seat }),
        z.object({ kind: z.literal("open"), winnerIdx: seat, loserIdx: seat, cardFromLoser: card }),
        z.object({
          kind: z.literal("settled"),
          winnerIdx: seat,
          loserIdx: seat,
          cardFromLoser: card,
          cardToLoser: z.optional(card),
          settledAt: z.optional(z.number()),
        }),
      ])
    ),
    playedRanks: playedRanksSchema,
    lastMove,
    dealtAt: z.optional(z.number()),
  })
  .check(
    z.superRefine((state, ctx) => {
      const id = repeatedCard(state as GameState);
      if (id !== undefined) ctx.addIssue({ code: "custom", message: `card ${id} more than once` });
    }),
    z.refine((state) => exchangeIsSatisfiable(state as GameState), UNSATISFIABLE_EXCHANGE)
  );

type Filled<T> = T extends (infer U)[] ? Filled<U>[] : T extends object ? { [K in keyof T]-?: Filled<T[K]> } : T;
type Mutual<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
/** Whether two types match field for field, optional fields included: neither may lack one the other has. */
export type Same<A, B> = Mutual<Filled<A>, Filled<B>>;
const declaresGameState: Same<z.infer<typeof gameStateSchema>, GameState> = true;
const declaresGameMode: Same<z.infer<typeof gameModeSchema>, GameMode> = true;
const declaresMatchLength: Same<z.infer<typeof matchLengthSchema>, MatchLength> = true;
void [declaresGameState, declaresGameMode, declaresMatchLength];

export type GameStateParse = { ok: true; state: GameState } | { ok: false; reason: string };

/** A stored state as the engine's, or the first thing wrong with it, its path leading. Only the current shape is read. */
export function parseGameState(raw: unknown): GameStateParse {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return { ok: false, reason: "no game state" };
  const parsed = gameStateSchema.safeParse(raw);
  if (parsed.success) return { ok: true, state: parsed.data };
  const issue = parsed.error.issues[0];
  const at = issue.path.join(".");
  return { ok: false, reason: at ? `game state ${at}: ${issue.message}` : issue.message };
}
