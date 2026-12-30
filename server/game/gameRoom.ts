// The process's live in-memory tables. Owned here rather than by
// server/socket/socket.ts so that reading one does not mean importing the socket
// server, and everything it drags in behind it.
import type { GameState, LastMove, MatchLength } from "../../lib/game/gameEngine.ts";
import type { LadderTerms } from "../../lib/game/rating.ts";
import type { ReplayMove } from "../../lib/game/replay.ts";
import type { RoundOverPayload } from "../../shared/protocol.ts";
import type { UnlockedAchievements } from "./roundResults.ts";
import type { PendingResult, VacatedSeat } from "../../shared/persistedEnvelope.ts";
import { deadline, voteDeadlineOf } from "./gameTimers.ts";

export interface OnlineGameState {
  gameState: GameState;
  /**
   * Finished rounds whose results have not committed, oldest first, as the envelope carries them.
   * One array for the table's life: a new match at the table keeps it, and entries leave it only
   * once their commit has landed (`server/game/roundResults.ts`).
   */
  readonly pendingResults: PendingResult[];
  /** The rounds of `pendingResults` known to be in the row: only those may be read as applied when the row lacks them. */
  readonly landedResults: Set<number>;
  /** The round whose `game:round_over` waits on its results commit. */
  roundOverDue?: number;
  /** engine seat index -> userId. A missing seat is a vacated (bot) seat. */
  readonly playerMap: Readonly<Record<number, string>>;
  roomId: string;
  /** The room's six-character join code, as `rooms.code` holds it. */
  joinCode: string;
  /** Ready gate for the next round of the running match, by userId. */
  readonly rematchVotes: ReadonlySet<string>;
  /** userId (or `bot:<seat>`) -> cumulative match points. */
  readonly cumulativeScores: Readonly<Record<string, number>>;
  maxPlayers: number;
  readonly matchTarget: number;
  matchLength: MatchLength;
  /** Rounds decided on this match so far. Zero on the one being dealt. */
  readonly roundsPlayed: number;
  readonly matchOver: boolean;
  /** Settled once a match, at its deal: a friendship made or ended later, or a bot taking a seat over, changes nothing. */
  readonly ladder: LadderTerms;
  /**
   * The match was ended by the unanimous vote, not played out. There is no
   * rematch from one (docs/product/GAME-RULES.md § Decisions) — the table goes back to the lobby,
   * and its finishingOrder are partial anyway.
   */
  readonly endedByVote?: boolean;
  /**
   * seat -> combination flags for the *current round* only, reset whenever one
   * deals. The engine does not track this, and GameResult has no other honest
   * source for playedBomb/playedJoker. Persisted in the game_state envelope so
   * a restart mid-round does not cost the seat its achievement eligibility.
   */
  roundFlags: Record<number, { bomb: boolean; joker: boolean }>;
  /**
   * seat -> the userId who walked out on the round being played. `playerMap` has
   * forgotten them by then and a seat missing from it scores as `bot:<seat>`,
   * which every stats and ladder write drops — so this is the only thing still
   * tying the seat to a person. Cleared wherever a new round deals: the abandonment
   * is recorded once, not in every remaining round.
   *
   * Persisted in the game_state envelope's `seats` block: which instance owns
   * the table moves at any moment (ADR-0003), and the one taking it over reads
   * the row and nothing else.
   */
  readonly abandonedSeats: ReadonlyMap<number, string>;
  /**
   * Seats dealt to a bot when this match's roster was built — a straight duel
   * or a bot-filled table from the start, never a human's seat this match.
   * `seatScoringOf` reads this to tell that seat apart from one a human
   * later walked out of: both score under the same `bot:<seat>` key, but only
   * the former may be crowned — nobody is left behind the latter to claim it.
   * Not in `playerMap`'s own shape (a `Record` can't say "was never a key"),
   * so it travels beside it rather than folding in.
   *
   * Restored from `personality` on a restart (`botSeatsFromPersonality`)
   * rather than from the `seats` block, because the engine state already
   * carries enough to derive it.
   */
  botSeatsAtStart: Set<number>;
  /**
   * Everyone whose seat at this table has been given up. `playerMap` has
   * forgotten them, so without this a rejoin cannot tell someone whose grace
   * ran out from an account that never sat here — and answers both the same.
   *
   * Cleared only by a reclaim, and never by a new round: the whole point is to
   * still recognise them rounds later. Persisted in the `seats` block, like
   * `abandonedSeats` — losing it falls back to UNAUTHORIZED on a rejoin.
   */
  readonly releasedSeats: ReadonlySet<string>;
  /**
   * Seat -> the account that used to hold it, for a seat a human has left
   * while the table is still live. This is the seat's half of
   * `releasedSeats`: that set answers "has this account given a seat up here",
   * this map answers "which seat, and who". Cleared on reclaim, and read by
   * the sanitizer (the `vacated` flag), `resolveRoundEnd` (a departed
   * player's frozen total) and the rejoin path (reclaiming the seat).
   *
   * Persisted in the `seats` block, like `abandonedSeats` and `releasedSeats`.
   * It is what makes the seat reclaimable for the life of the match and what
   * lets the table vote to end it, so a restart losing it is not a courtesy.
   */
  readonly vacatedSeats: ReadonlyMap<number, VacatedSeat>;
  /**
   * Seats currently held to the minimum legal move because their human left
   * mid-round — the takeover plays weakly only for the round it happened on
   * (docs/product/GAME-RULES.md § Decisions). Cleared at every `dealRound`, so a seat vacated
   * between rounds is never weak: there is no round in progress to protect, and
   * it plays properly from its first turn as a bot.
   *
   * Persisted in the `seats` block, with `abandonedSeats`, `releasedSeats` and
   * `vacatedSeats`: a takeover mid-round must hold the seat weak for the rest of
   * that round, not from the next deal.
   */
  readonly weakSeats: ReadonlySet<number>;
  /**
   * Votes to end the match outright once a seat has been vacated
   * (docs/product/GAME-RULES.md § Decisions) — the same unanimity-among-seated-humans shape as
   * `rematchVotes`, kept apart because it answers a different question and
   * runs mid-round as well as between rounds. Cleared whenever the roster
   * changes (a vacate or a reclaim) or a new round deals, so a stale unanimous
   * vote from a different table can never end one it was never taken on.
   */
  readonly endMatchVotes: ReadonlySet<string>;
  /**
   * When the acting seat's AFK window runs out, in server time. Undefined when
   * nothing is on the clock. Memory only — re-armed on the next move.
   */
  turnDeadlineMs?: number;
  /**
   * userIds whose last turn ran out: the room is told of the first in a run, not of each. Memory
   * only, since a table that changes instances at worst says it once more.
   */
  timedOut: Set<string>;
  /**
   * userIds the vote deadline dealt in unasked, until they act: one whose clock runs out first goes to
   * a bot. Memory only, so a restart forgives one missed turn.
   */
  carriedIn: Set<string>;
  /**
   * The seat the next round deals from. The two extra cards of a 54-card deal
   * land on it and its neighbour, so it advances every round — seat 0 is always
   * the host, and a fixed origin would favour the host's half all match.
   */
  dealFirstSeat: number;
  /**
   * userIds watching without a seat. Deliberately not persisted: a spectator
   * who reconnects spectates again, and a restart dropping them costs nothing.
   */
  spectators: Set<string>;
  /**
   * This round's move log, written once to `round_replays` at game over, and
   * carried in the envelope so a round restored mid-way still gets its replay.
   * `null` means this round cannot produce a replay — restored from a row that
   * held none, or past MAX_REPLAY_MOVES — and none will be written.
   */
  moveLog: ReplayMove[] | null;
  /** What the log's first move followed, the deal or the giveback: stored beside the log, not in it. */
  replayOpening?: LastMove;
  /**
   * The `game:round_over` this round's `handleRoundOver` broadcast to the room, kept
   * so a client that was away for it can be sent the same payload on rejoin
   * instead of being left with an empty score map. Cleared wherever
   * `dealRound` starts the next round; undefined for a table rehydrated after
   * a restart, like the other memory-only fields above.
   */
  lastRoundOverPayload?: RoundOverPayload;
  /** The achievements told to each player since the last deal, by user id, for the same rejoin. */
  unlocked?: UnlockedAchievements;
  /**
   * What the match's committed rounds did to each rating, counting only rounds later than `after`,
   * the last match's newest. Undefined on a match restored part-way, whose earlier rounds nobody
   * here saw commit.
   */
  readonly matchRatings?: { readonly after: number; readonly deltas: Readonly<Record<string, number>> };
  /** The last `seq` a state of this table was sent under; every state built to send takes the next. */
  seq: number;
}

export const activeGames = new Map<string, OnlineGameState>();

/** Round results held in memory across every table, and when the oldest finished; in memory only, as a scrape calls it. */
export function pendingResultsHeld(): { count: number; oldestFinishedAt: number | null } {
  let count = 0;
  let oldestFinishedAt: number | null = null;
  for (const game of activeGames.values()) {
    for (const { finishedAt } of game.pendingResults) {
      count++;
      if (oldestFinishedAt === null || finishedAt < oldestFinishedAt) oldestFinishedAt = finishedAt;
    }
  }
  return { count, oldestFinishedAt };
}

let shuttingDown = false;

/**
 * Called before `io.close()`. Two things read it: a lobby seat held for a grace
 * period the next process will never honour is a room nobody can join, and a
 * table action routed to another instance is work this process will not be here
 * to finish. It lives here rather than beside either of them because both must
 * see it and neither may import the other.
 */
export function beginShutdown(): void {
  shuttingDown = true;
}

/** For a test process that outlives the shutdown it staged; production never undoes one. */
export function __resetShutdown(): void {
  shuttingDown = false;
}

export function isShuttingDown(): boolean {
  return shuttingDown;
}
export const socketRoomMap = new Map<string, string>();
// Spectators are tracked apart from socketRoomMap on purpose: that map drives
// the disconnect and leave paths for *seated* players, and a spectator dropping
// out must not run a single line of them.
export const spectatorRoomMap = new Map<string, string>();
/**
 * The socket *this process* is serving for an account, and deliberately only
 * that. Everything addressed to a person goes to `userRoom(userId)` through the
 * adapter instead, which is what reaches the other instances.
 *
 * What is left needs a local socket object rather than an address: closing a
 * replaced session while carrying its room association over, evicting a deleted
 * account, and asking whether anyone at a finished table is still here before
 * disposing of it. Each is answered with `io.sockets.sockets.get(...)`, which
 * only ever knows about this process — so the map is exactly as wide as its
 * remaining job. The cluster-wide half of the singleton rule is
 * `evictRemoteSessions` in `server/socket/socketPresence.ts`.
 */
export const userSocketMap = new Map<string, string>();

/**
 * The Socket.IO room every one of an account's sockets joins, so a message for
 * a *person* is addressed to the person rather than to a socket id looked up in
 * a map.
 *
 * The map has one failure mode and it is silent: a send that resolves through it
 * skips anyone whose entry is missing at that instant, and the caller cannot
 * tell that from "delivered". A room is right when the account has no socket,
 * one, or two mid-eviction, and it is the same call that reaches another
 * instance once an adapter exists.
 */
export function userRoom(userId: string): string {
  return `user:${userId}`;
}

/**
 * Whether a socket connected after `at`, which is on socket.io's handshake clock: real time,
 * stamped by whichever instance accepted it.
 */
export function openedAfter(socket: { handshake: { issued: number } }, at: number): boolean {
  return socket.handshake.issued > at;
}


/** Everyone a table's state and room emits reach: its seated humans, then its spectators. */
export function audienceOf(game: OnlineGameState): string[] {
  return [...Object.values(game.playerMap), ...game.spectators];
}

/** `audienceOf` the table this process holds in `roomId`; null when it holds none there. */
export function heldAudience(roomId: string): string[] | null {
  const game = activeGames.get(roomId);
  return game ? audienceOf(game) : null;
}

/** Who may vote: the users every vote gate waits on and every `*_vote_state` total counts.
 * A bot, and a seat whose player left, can answer nothing and hold no vote. */
export function seatedVoters(game: OnlineGameState): string[] {
  return Object.values(game.playerMap);
}

/** The next-round tally, with its deadline while one is armed. */
export function voteStateOf(game: OnlineGameState) {
  const deadlineMs = deadline("voteDeadline", game.roomId);
  return {
    votes: Array.from(game.rematchVotes),
    total: seatedVoters(game).length,
    ...(deadlineMs === undefined ? {} : voteDeadlineOf(deadlineMs)),
  };
}

/** The name a table shows for a seat: read from the database at the deal, never from a socket. */
export function seatName(game: OnlineGameState, seat: number | null): string {
  return seat === null ? "" : (game.gameState.players[seat]?.name ?? "");
}
