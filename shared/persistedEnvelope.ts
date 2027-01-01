// The stored `active_games.game_state` envelope, shared so `shared/schema.ts` can type the column
// without importing the server.
import { z } from "zod";
import {
  buildCombination,
  type Card,
  type GameMode,
  type GameState,
  type LastMove,
} from "../lib/game/gameEngine.ts";
import { cardOf, packCard, packCards, type Packed } from "./packedCards.ts";
import type { LadderTerms, Standing } from "../lib/game/rating.ts";
import { MAX_REPLAY_MOVES, openingCounts, type ReplayMove, type ReplaySeat } from "../lib/game/replay.ts";
import { roundOverSchema, type RoundOverPayload } from "./protocol.ts";
import {
  combination,
  gameModeSchema,
  lastMove,
  matchLengthSchema,
  parseGameState,
  seat,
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
  /** Null on a vacancy whose mark cannot be read: still reclaimable, with nothing to report. */
  away: AwayMark | null;
}

/**
 * The vacate bookkeeping, as the stored row carries it: Maps as `[key, value]`
 * pairs, Sets as plain arrays. Its fields are the live collections of the
 * same names on `OnlineGameState`, and the instance taking a table over reads
 * them from here and nowhere else — they are what make a vacated seat
 * reclaimable, the end-match vote reachable and its tally kept, the walkout an
 * abandonment and the takeover weak for the rest of the round
 * (docs/product/GAME-RULES.md § Decisions).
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

/** One step of the upgrade chain: a stored row at one version, as the next version writes it. */
export type EnvelopeUpgrade = (row: Record<string, unknown>) => Record<string, unknown>;

/**
 * `ENVELOPE_UPGRADES[i]` lifts a row from `OLDEST_GAME_SCHEMA_VERSION + i` to the next version, on
 * the stored form, before any parse (ADR-0032: a release never ends a match). Appending a step
 * goes with a version bump; do both whenever the persisted shape changes, or how strictly it is read,
 * and keep the old version's fixture (tests/server/storedShapeVersions.test.ts).
 *
 * The store's SQL reads `match`, `gameState.roundOver` and `pendingResults` from rows no step has
 * touched, and a write keeps the row's own `pendingResults` (`activeGameStore.write`): a step may
 * change those only so that both versions' entries still read.
 */
export const ENVELOPE_UPGRADES: readonly EnvelopeUpgrade[] = [
  // 2: a pending entry may hold `standings`. One without is a round of version 1, rated by its own results.
  // A match of version 1 past its first round has been moving the ranking round by round, so its end must not.
  (row) => {
    const match = row.match as Record<string, unknown> | undefined;
    return { ...row, match: match?.roundsPlayed ? { ...match, ladder: null } : match, schemaVersion: 2 };
  },
];

/** A row below this is discarded. */
export const OLDEST_GAME_SCHEMA_VERSION = 1;

/** A literal because tools/release/guards.mjs reads it as text; a test holds it to the chain. */
export const GAME_SCHEMA_VERSION = 2;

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
  // Defaulted rather than required: a row missing it restores as a match with
  // no rounds behind it, which costs the results board one number and never
  // the round.
  roundsPlayed: z.number().int().min(0).catch(0).default(0),
  endedByVote: z.boolean().catch(false).default(false),
  matchOver: z.boolean({ error: "match verdict missing" }),
  rematchVotes: z.unknown().optional().transform(readStrings),
  ladder: ladderTerms,
}, { error: "no match state" });

export type PersistedMatch = z.infer<typeof persistedMatchSchema>;

/**
 * One replayed move as a row stores it: the seat, then the ids of the cards it
 * played, none for a pass. A combination's type and strength are
 * `buildCombination`'s to re-derive from its cards — it built every combination
 * the engine played, so it rebuilds each one exactly.
 */
export type StoredReplayMove = [seat: number, ...cardIds: string[]];

/**
 * A round's log as `active_games` and `round_replays` store it. `hands` is every
 * seat's hand size before the first move: a hand only shrinks by what its seat
 * plays, so each move's `handCounts` are re-derived from it.
 */
export interface StoredMoveLog {
  hands: number[];
  moves: StoredReplayMove[];
}

/** A `PendingResult` as the row stores it: its replay in the stored form. */
export type StoredPendingResult = Omit<PendingResult, "moveLog"> & { moveLog: StoredMoveLog | null };

/**
 * The stored `game_state` blob: everything about a live table except the room
 * id that keys it and the `updated_at` the sweep filters on.
 *
 * One versioned document rather than a column each, so a row is upgraded or
 * refused whole — and adding a field costs no migration.
 *
 * `gameState` is nested, not spread: `GameState` has its own `gameMode`, which
 * a flat envelope would have the match's overwrite.
 */
export interface PersistedEnvelope {
  schemaVersion: number;
  gameState: Packed<GameState>;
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
  moveLog: StoredMoveLog | null;
  replayOpening: LastMove | null;
  /** Oldest first; the row is never discarded while one is here. */
  pendingResults: StoredPendingResult[];
  /** The last `seq` a state of this table was sent under (`StateOrder` in shared/protocol.ts). */
  seq: number;
}

/** The replay a caller hands `packPersistedState`, before it is stored. */
export interface PersistedReplay {
  moveLog: ReplayMove[] | null;
  replayOpening: LastMove | null;
}

const gameResult = z.object({
  userId: z.string(),
  placement: z.number().int().positive(),
  playerCount: z.number().int().positive(),
  playedBomb: z.boolean(),
  playedJoker: z.boolean(),
  matchWon: z.boolean(),
  opponentsFinished: z.number().int().nonnegative(),
  abandoned: z.boolean().optional(),
  cutShort: z.boolean().optional(),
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
  /** What the match this entry ends is rated on, carried so a retry rates it as the first try would have; null while it goes on. */
  ladder: LadderTerms;
  standings?: Standing[];
  /** Empty where the entry only rates a match that ended with no round to record. */
  results: StoredGameResult[];
  outcome: RoundOutcome;
  seats: ReplaySeat[];
  opening: LastMove | null;
  /** Null when the round writes no replay. */
  moveLog: ReplayMove[] | null;
}

/** Every write packs the whole log again, and a logged move never changes. */
const packedMoves = new WeakMap<ReplayMove, StoredReplayMove>();

function packReplayMove(move: ReplayMove): StoredReplayMove {
  let packed = packedMoves.get(move);
  if (!packed) packedMoves.set(move, (packed = [move.seat, ...(move.combo?.cards.map(packCard) ?? [])]));
  return packed;
}

export const packMoveLog = (moveLog: ReplayMove[]): StoredMoveLog => ({
  hands: openingCounts(moveLog),
  moves: moveLog.map(packReplayMove),
});

/** A pending round in its stored form; the store appends one to a row it keeps the rest of. */
export function packPendingResult(entry: PendingResult): StoredPendingResult {
  return { ...entry, moveLog: entry.moveLog && packMoveLog(entry.moveLog) };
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
    gameState: packCards(gameState),
    roundFlags,
    dealFirstSeat,
    joinCode,
    match,
    seats,
    moveLog: replay.moveLog && packMoveLog(replay.moveLog),
    replayOpening: replay.replayOpening,
    pendingResults: pendingResults.map(packPendingResult),
    seq,
  };
}

/** The envelope read back: cards and replay moves whole again. */
export type PersistedRestore =
  | ({
      ok: true;
      unreadablePendingResults: number;
      gameState: GameState;
      moveLog: ReplayMove[] | null;
      pendingResults: PendingResult[];
    } & Omit<PersistedEnvelope, "schemaVersion" | "gameState" | "moveLog" | "pendingResults">)
  | { ok: false; reason: string; newer?: true };

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * The card an id names. Anything else — an id no deck card has, a card stored
 * whole as an object — comes back as a string, which is what is left for the
 * schemas to refuse, in their words: only the id form is read.
 */
function expandCard(value: unknown): unknown {
  if (typeof value !== "string") return "";
  return cardOf(value) ?? value;
}

const expandCards = (value: unknown): unknown => (Array.isArray(value) ? value.map(expandCard) : value);

function expandCombination(value: unknown): unknown {
  return isPlainObject(value) && Array.isArray(value.cards) ? { ...value, cards: expandCards(value.cards) } : value;
}

function expandGameState(value: unknown): unknown {
  if (!isPlainObject(value)) return value;
  const state: Record<string, unknown> = { ...value };
  if (Array.isArray(value.players)) {
    state.players = value.players.map((player) =>
      isPlainObject(player) && Array.isArray(player.hand) ? { ...player, hand: expandCards(player.hand) } : player
    );
  }
  if (isPlainObject(value.lastPlayedCombination)) state.lastPlayedCombination = expandCombination(value.lastPlayedCombination);
  if (value.openingCard !== null && value.openingCard !== undefined) state.openingCard = expandCard(value.openingCard);
  if (isPlainObject(value.startReason) && value.startReason.card !== undefined) {
    state.startReason = { ...value.startReason, card: expandCard(value.startReason.card) };
  }
  if (isPlainObject(value.exchangePhase)) {
    const phase: Record<string, unknown> = { ...value.exchangePhase };
    if (phase.cardFromLoser !== undefined) phase.cardFromLoser = expandCard(phase.cardFromLoser);
    if (phase.cardToLoser !== undefined) phase.cardToLoser = expandCard(phase.cardToLoser);
    state.exchangePhase = phase;
  }
  return state;
}

/** A stored log whole again, or what was stored where it is not one: the move schema refuses that, costing the replay. */
function expandMoveLog(value: unknown): unknown {
  if (!isPlainObject(value) || !Array.isArray(value.hands) || !Array.isArray(value.moves)) return value;
  let handCounts = value.hands as number[];
  const moves: unknown[] = [];
  for (const stored of value.moves as unknown[]) {
    if (!Array.isArray(stored)) return value;
    const [seat, ...ids] = stored as [number, ...unknown[]];
    if (!(seat in handCounts)) return value;
    const cards = ids.map(expandCard);
    const combo = cards.length > 0 && cards.every(isPlainObject) ? buildCombination(cards as unknown as Card[]) : null;
    if (cards.length > 0 && !combo) return value;
    handCounts = handCounts.with(seat, handCounts[seat]! - cards.length);
    moves.push({ seat, combo, handCounts });
  }
  return moves;
}

function expandPendingResults(value: unknown): unknown {
  if (!Array.isArray(value)) return value;
  return value.map((entry) => (isPlainObject(entry) ? { ...entry, moveLog: expandMoveLog(entry.moveLog) } : entry));
}

const replayMove = z.object({ seat, combo: z.nullable(combination), handCounts: z.array(z.number().int().nonnegative()) });

/** A `round_replays` row's moves whole again; null where they cannot be read. */
export function unpackMoveLog(stored: unknown): ReplayMove[] | null {
  const parsed = z.array(replayMove).safeParse(expandMoveLog(stored));
  return parsed.success ? parsed.data : null;
}

const pendingResult = z.object({
  round: z.number().int().positive(),
  finishedAt: z.number().int().positive(),
  gameMode: gameModeSchema,
  ladder: ladderTerms,
  standings: z.array(z.object({ userId: z.string(), placement: z.number().int().positive() })).optional(),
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
  // block restores with empty collections rather than being refused.
  seats: z.unknown().optional().transform(readPersistedSeats),
  // A log that does not parse costs the round its replay, never the table.
  moveLog: z.array(replayMove).max(MAX_REPLAY_MOVES).nullable().catch(null),
  replayOpening: z.nullable(lastMove).catch(null),
  pendingResults: z.unknown().optional().transform(readPendingResults),
  // A row with no readable counter restores at 0: its restore moves the epoch, which outranks any seq.
  seq: z.number().int().nonnegative().catch(0).default(0),
});

/**
 * Reads a stored blob back, or says why it cannot be. The version stamp is
 * checked before the parse — it answers "may this row be restored at all",
 * which a field schema cannot — an older row the chain reaches is upgraded,
 * a newer one is left to the build that wrote it, and the schema's first complaint becomes the
 * reason; `gameState`'s is `parseGameState`'s. `match.playerMap` and `seats`
 * are filtered entry by entry rather than refused: a wholly malformed map
 * reads back as an empty one, which the caller's seat check turns into
 * UNAUTHORIZED.
 */
export function unpackPersistedState(
  stored: unknown,
  upgrades: readonly EnvelopeUpgrade[] = ENVELOPE_UPGRADES
): PersistedRestore {
  if (!isPlainObject(stored)) return { ok: false, reason: "not an object" };
  const version = stored.schemaVersion;
  const current = OLDEST_GAME_SCHEMA_VERSION + upgrades.length;
  if (typeof version === "number" && version > current) {
    return { ok: false, newer: true, reason: `schema version ${version} is newer` };
  }
  if (typeof version !== "number" || !Number.isInteger(version) || version < OLDEST_GAME_SCHEMA_VERSION) {
    return { ok: false, reason: `schema version ${String(version)}` };
  }
  let persisted = stored;
  try {
    for (const upgrade of upgrades.slice(version - OLDEST_GAME_SCHEMA_VERSION)) persisted = upgrade(persisted);
  } catch {
    return { ok: false, reason: `schema version ${version} could not be upgraded` };
  }
  // Cards and replay moves are made whole first, so the schemas below stay
  // the one validation authority.
  const parsed = persistedEnvelopeSchema.safeParse({
    ...persisted,
    gameState: expandGameState(persisted.gameState),
    moveLog: expandMoveLog(persisted.moveLog),
    pendingResults: expandPendingResults(persisted.pendingResults),
  });
  if (!parsed.success) {
    return { ok: false, reason: parsed.error.issues[0]?.message ?? "malformed envelope" };
  }
  const gameState = parseGameState(parsed.data.gameState);
  if (!gameState.ok) return { ok: false, reason: gameState.reason };
  const pending = persisted.pendingResults;
  const unreadablePendingResults = Array.isArray(pending) ? pending.length - parsed.data.pendingResults.length : 0;
  return { ok: true, ...parsed.data, gameState: gameState.state, unreadablePendingResults };
}
