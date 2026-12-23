// The stored `active_games.game_state` envelope, shared so `shared/schema.ts` can type the column
// without importing the server.
import { z } from "zod";
import type { GameMode, GameState, LastMove } from "../lib/game/gameEngine.ts";
import type { LadderTerms } from "../lib/game/rating.ts";
import { MAX_REPLAY_MOVES, type ReplayMove, type ReplaySeat } from "../lib/game/replay.ts";
import { roundOverSchema, type RoundOverPayload } from "./protocol.ts";
import {
  combination,
  gameModeSchema,
  lastMove,
  matchLengthSchema,
  parseGameState,
  seat,
  storedShapeAt,
  type ShapesSince,
} from "./gameStateSchema.ts";

const isSeat = (value: unknown): value is number =>
  typeof value === "number" && Number.isInteger(value) && value >= 0;

/** seat -> userId from the persisted map, dropping any entry that is not one. */
export function readPersistedPlayerMap(storedMap: unknown): Record<number, string> {
  const map: Record<number, string> = {};
  if (storedMap && typeof storedMap === "object" && !Array.isArray(storedMap)) {
    for (const [key, value] of Object.entries(storedMap as Record<string, unknown>)) {
      const seat = Number(key);
      if (isSeat(seat) && typeof value === "string") {
        map[seat] = value;
      }
    }
  }
  return map;
}

/**
 * Where the match stood when a seat was vacated: the rounds decided by then, and the length of the
 * deal's move log, null between deals. What a reclaim reports is measured from it.
 */
export interface AwayMark {
  rounds: number;
  moves: number | null;
}

export interface VacatedSeat {
  userId: string;
  username: string;
  /** Null on a vacancy a row stored before version 16, or with a mark it cannot read: still reclaimable, with nothing to report. */
  away: AwayMark | null;
}

/**
 * The vacate bookkeeping, as the stored row carries it: Maps as `[key, value]`
 * pairs, Sets as plain arrays. Its fields are the live collections of the
 * same names on `OnlineGameState`, and the instance taking a table over reads
 * them from here and nowhere else — they are what make a vacated seat
 * reclaimable, the end-match vote reachable and its tally kept, the walkout an
 * abandonment and the takeover weak for the rest of the round
 * (docs/GAME-RULES.md § Decisions).
 */
export interface PersistedSeats {
  vacatedSeats: [number, VacatedSeat][];
  releasedSeats: string[];
  weakSeats: number[];
  abandonedSeats: [number, string][];
  endMatchVotes: string[];
}

/** The strings of a stored array, dropping any entry that is not one. */
function readStrings(stored: unknown): string[] {
  return Array.isArray(stored) ? stored.filter((id): id is string => typeof id === "string") : [];
}

/** The pair entries of a stored Map whose values `readValue` accepts. */
function readPersistedPairs<V>(
  stored: unknown,
  readValue: (value: unknown) => V | null
): [number, V][] {
  if (!Array.isArray(stored)) return [];
  const pairs: [number, V][] = [];
  for (const entry of stored) {
    if (!Array.isArray(entry) || entry.length !== 2 || !isSeat(entry[0])) continue;
    const value = readValue(entry[1]);
    if (value !== null) pairs.push([entry[0], value]);
  }
  return pairs;
}

const isCount = (n: unknown): n is number => Number.isInteger(n) && (n as number) >= 0;

function readAwayMark(stored: unknown): AwayMark | null {
  if (!stored || typeof stored !== "object") return null;
  const { rounds, moves } = stored as Partial<Record<keyof AwayMark, unknown>>;
  return isCount(rounds) && (moves === null || isCount(moves)) ? { rounds, moves } : null;
}

function readVacatedSeat(value: unknown): VacatedSeat | null {
  if (!value || typeof value !== "object") return null;
  const { userId, username, away } = value as Partial<Record<keyof VacatedSeat, unknown>>;
  if (typeof userId !== "string" || typeof username !== "string") return null;
  return { userId, username, away: readAwayMark(away) };
}

/**
 * The vacate bookkeeping from a stored row, filtered entry by entry the way
 * `readPersistedPlayerMap` is: an absent block reads back as empty
 * collections, which is how a row written without one restores, and a
 * malformed one never throws.
 */
function readPersistedSeats(stored: unknown): PersistedSeats {
  const block = stored && typeof stored === "object" && !Array.isArray(stored)
    ? (stored as Record<string, unknown>)
    : {};
  return {
    vacatedSeats: readPersistedPairs(block.vacatedSeats, readVacatedSeat),
    releasedSeats: readStrings(block.releasedSeats),
    weakSeats: Array.isArray(block.weakSeats) ? block.weakSeats.filter(isSeat) : [],
    abandonedSeats: readPersistedPairs(block.abandonedSeats, (value) =>
      typeof value === "string" ? value : null
    ),
    endMatchVotes: readStrings(block.endMatchVotes),
  };
}

/**
 * Bumped whenever the persisted shape of a game changes, or how strictly it is
 * read. A row older than `OLDEST_GAME_SCHEMA_VERSION` can hold hands that no
 * longer match the current rules — rehydrating it deals a silently corrupt game
 * instead of crashing, so it is rejected, not restored. Rows from
 * `OLDEST_GAME_SCHEMA_VERSION` on are restored, each held to the current parse.
 * Held to the stored shape by tests/server/storedShapeVersions.test.ts.
 */
export const GAME_SCHEMA_VERSION = 17;

/**
 * The oldest row still restored. Raise it to GAME_SCHEMA_VERSION when a bump changes what a
 * row holds and `parseGameState` keeps no reading of the older shape; leave it when the bump only
 * tightens the parse, which still holds every row to it.
 */
export const OLDEST_GAME_SCHEMA_VERSION = 5;

/** The version each later stored shape began at (`storedShapeAt`). */
export const SHAPES_SINCE: ShapesSince = { exchangeFlags: 7, current: 8 };

/** A row that does not say, or says it unreadably, counts for nothing. */
const ladderTerms = z
  .object({ friends: z.array(z.tuple([z.string(), z.string()])) })
  .nullable()
  .catch(null)
  .default(null) satisfies z.ZodType<LadderTerms>;

export type RoundFlags = Record<number, { bomb: boolean; joker: boolean }>;

/**
 * The match bookkeeping that outlives the round on the table, declared once:
 * this schema is what a stored row is parsed with on restore, and
 * `PersistedMatch` is the shape the write side is held to. A new field is
 * added here and nowhere else.
 */
export const persistedMatchSchema = z.object({
  playerMap: z.unknown().optional().transform(readPersistedPlayerMap),
  scores: z.record(
    z.string(),
    z.number({ error: (iss) => (iss.input === undefined ? "scores are missing" : "scores are not all numbers") }),
    { error: "scores are not all numbers" },
  ),
  gameMode: z.enum(gameModeSchema.options, { error: (iss) => `game mode ${String(iss.input)}` }),
  matchLength: z.enum(matchLengthSchema.options, { error: (iss) => `match length ${String(iss.input)}` }),
  matchTarget: z.number({ error: "match target missing" }).int("match target missing").min(1, "match target missing"),
  maxPlayers: z.number({ error: "max players missing" }).int("max players missing").min(1, "max players missing"),
  // Defaulted rather than required: a row written before the field existed
  // restores as a match with no rounds behind it, which costs the results
  // board one number and never the round.
  roundsPlayed: z.number().int().min(0).catch(0).default(0),
  endedByVote: z.boolean().catch(false).default(false),
  matchOver: z.boolean({ error: "match verdict missing" }),
  rematchVotes: z.unknown().optional().transform(readStrings),
  ladder: ladderTerms,
}, { error: "no match state" });

export type PersistedMatch = z.infer<typeof persistedMatchSchema>;

/**
 * The stored `game_state` blob: everything about a live table except the room
 * id that keys it and the `updated_at` the sweep filters on.
 *
 * One versioned document rather than a column each, so a `GAME_SCHEMA_VERSION`
 * bump refuses a stale row whole — and adding a field costs no `db:push`.
 *
 * `gameState` is nested, not spread: `GameState` has its own `gameMode`, which
 * a flat envelope would have the match's overwrite.
 */
export interface PersistedEnvelope {
  schemaVersion: number;
  gameState: GameState;
  roundFlags: RoundFlags;
  dealFirstSeat: number;
  /**
   * The room's six-character join code. Stored here as well as in `rooms.code`
   * because a cold-start rejoin has to be able to draw the room screen when
   * that row is gone, and a code cannot be invented — an unjoinable one on
   * screen is worse than none.
   */
  joinCode: string;
  match: PersistedMatch;
  seats: PersistedSeats;
  /** The round's replay so far; null when it will produce none. */
  moveLog: ReplayMove[] | null;
  replayOpening: LastMove | null;
  /** Oldest first; the row is never discarded while one is here. */
  pendingResults: PendingResult[];
  /** The last `seq` a state of this table was sent under (`StateOrder` in shared/protocol.ts). */
  seq: number;
}

export type PersistedReplay = Pick<PersistedEnvelope, "moveLog" | "replayOpening">;

const gameResult = z.object({
  userId: z.string(),
  placement: z.number().int().positive(),
  playerCount: z.number().int().positive(),
  playedBomb: z.boolean(),
  playedJoker: z.boolean(),
  matchWon: z.boolean(),
  opponentsFinished: z.number().int().nonnegative(),
  abandoned: z.boolean().optional(),
});

/** `lib/achievements.ts`'s `GameResult`, as a row stores it. */
export type StoredGameResult = z.infer<typeof gameResult>;

/** `game:round_over` as the round decided it, before the results commit names the ratings. */
export type RoundOutcome = Omit<RoundOverPayload, "ratingDeltas" | "ratingsAfter">;

/**
 * A finished round whose results have not committed yet (ADR 0014, decision 1). `round` is the
 * entry's identity and equals `finishedAt`, in epoch ms: `roundsPlayed` restarts each match.
 */
export interface PendingResult {
  round: number;
  finishedAt: number;
  gameMode: GameMode;
  /** The match's terms, carried with the round so a retry rates it as the first try would have. */
  ladder: LadderTerms;
  results: StoredGameResult[];
  outcome: RoundOutcome;
  seats: ReplaySeat[];
  opening: LastMove | null;
  /** Null when the round writes no replay. */
  moveLog: ReplayMove[] | null;
}

export function packPersistedState(
  gameState: GameState,
  roundFlags: RoundFlags,
  dealFirstSeat: number,
  joinCode: string,
  match: PersistedMatch,
  seats: PersistedSeats,
  replay: PersistedReplay = { moveLog: null, replayOpening: null },
  pendingResults: PendingResult[] = [],
  seq = 0
): PersistedEnvelope {
  return {
    schemaVersion: GAME_SCHEMA_VERSION,
    gameState,
    roundFlags,
    dealFirstSeat,
    joinCode,
    match,
    seats,
    ...replay,
    pendingResults,
    seq,
  };
}

export type PersistedRestore =
  | ({ ok: true; unreadablePendingResults: number } & Omit<PersistedEnvelope, "schemaVersion">)
  | { ok: false; reason: string; newer?: true };

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

const replayMove = z.object({ seat, combo: z.nullable(combination), handCounts: z.array(z.number().int().nonnegative()) });

const pendingResult = z.object({
  round: z.number().int().positive(),
  finishedAt: z.number().int().positive(),
  gameMode: gameModeSchema,
  ladder: ladderTerms,
  results: z.array(gameResult),
  outcome: z.object(roundOverSchema.shape).omit({ ratingDeltas: true, ratingsAfter: true }),
  seats: z.array(
    z.object({
      seatIndex: seat,
      userId: z.string().nullable(),
      vacatedBy: z.string().nullable().optional(),
      name: z.string(),
    })
  ),
  opening: z.nullable(lastMove),
  moveLog: z.array(replayMove).nullable(),
}) satisfies z.ZodType<PendingResult>;

/** Entry by entry, like `readPersistedSeats`: one that does not parse cannot be applied, and must not cost the table. */
function readPendingResults(stored: unknown): PendingResult[] {
  if (!Array.isArray(stored)) return [];
  return stored.flatMap((entry) => {
    const parsed = pendingResult.safeParse(entry);
    return parsed.success ? [parsed.data] : [];
  });
}

const roundFlag = z.boolean({ error: "round flags are not all booleans" });

/**
 * The envelope a stored row must parse into. Declared here and nowhere else:
 * `packPersistedState` writes this shape (a parity test pins its keys to the
 * schema's), `unpackPersistedState` refuses anything that does not satisfy it.
 */
export const persistedEnvelopeSchema = z.object({
  // Held to `parseGameState` once the rest of the envelope has parsed.
  gameState: z.unknown().optional(),
  roundFlags: z.record(z.string(), z.object({ bomb: roundFlag, joker: roundFlag }, { error: "no round flags" }), {
    error: "no round flags",
  }),
  dealFirstSeat: z.number({ error: "no deal rotation" }).int("no deal rotation").nonnegative("no deal rotation"),
  joinCode: z.string({ error: "no join code" }).min(1, "no join code"),
  match: persistedMatchSchema,
  // Read through a filter rather than declared required, so a row without the
  // block restores with four empty collections. Refusing it instead would
  // dispose every live table that lacks it.
  seats: z.unknown().optional().transform(readPersistedSeats),
  // A log that does not parse costs the round its replay, never the table.
  moveLog: z.array(replayMove).max(MAX_REPLAY_MOVES).nullable().catch(null),
  replayOpening: z.nullable(lastMove).catch(null),
  pendingResults: z.unknown().optional().transform(readPendingResults),
  // A row from before the counter restores at 0: its restore moves the epoch, which outranks any seq.
  seq: z.number().int().nonnegative().catch(0).default(0),
});

/**
 * Reads a stored blob back, or says why it cannot be. The version stamp is
 * checked before the parse — it answers "may this row be restored at all",
 * which a field schema cannot — and the schema's first complaint becomes the
 * reason; `gameState`'s is `parseGameState`'s. `match.playerMap` and `seats`
 * are filtered entry by entry rather than refused: a wholly malformed map
 * reads back as an empty one, which the caller's seat check turns into
 * UNAUTHORIZED.
 */
export function unpackPersistedState(persisted: unknown): PersistedRestore {
  if (!isPlainObject(persisted)) return { ok: false, reason: "not an object" };
  const version = persisted.schemaVersion;
  if (typeof version === "number" && version > GAME_SCHEMA_VERSION) {
    return { ok: false, newer: true, reason: `schema version ${version} is newer` };
  }
  if (typeof version !== "number" || version < OLDEST_GAME_SCHEMA_VERSION) {
    return { ok: false, reason: `schema version ${String(persisted.schemaVersion)}` };
  }
  const parsed = persistedEnvelopeSchema.safeParse(persisted);
  if (!parsed.success) {
    return { ok: false, reason: parsed.error.issues[0]?.message ?? "malformed envelope" };
  }
  const gameState = parseGameState(parsed.data.gameState, storedShapeAt(version, SHAPES_SINCE));
  if (!gameState.ok) return { ok: false, reason: gameState.reason };
  const stored = persisted.pendingResults;
  const unreadablePendingResults = Array.isArray(stored) ? stored.length - parsed.data.pendingResults.length : 0;
  return { ok: true, ...parsed.data, gameState: gameState.state, unreadablePendingResults };
}
