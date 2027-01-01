// tests/server/tableState.test.ts — a table packed for active_games and read back
// is the table that was packed, minus what never leaves memory. No database.
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { MEMORY_ONLY, PERSISTED, fromEnvelope, newTable, toEnvelope } from "../../server/game/tableState.ts";
import { GAME_SCHEMA_VERSION } from "../../shared/persistedEnvelope.ts";
import { DEFAULT_MATCH_LENGTH, firstTargetFor, startRound } from "../../lib/game/gameEngine.ts";
import type { GameMode, GameState } from "../../lib/game/gameEngine.ts";
import type { OnlineGameState } from "../../server/game/gameRoom.ts";
import type { RoundOverPayload } from "../../shared/protocol.ts";
import type { PendingResult } from "../../shared/persistedEnvelope.ts";
import { foldRatings } from "../../server/game/matchLedger.ts";
import { onlineTable } from "../helpers/onlineTable.ts";

const ROOM = "table-state-room";

/** What jsonb hands back: `undefined` properties gone, everything plain. */
const PENDING: PendingResult = {
  round: 1_790_000_000_000,
  finishedAt: 1_790_000_000_000,
  gameMode: "free_for_all",
  ladder: { friends: [["alice", "bob"]] },
  results: [
    { userId: "alice", placement: 1, playerCount: 2, playedBomb: false, playedJoker: true, matchWon: false, opponentsFinished: 0 },
    { userId: "bob", placement: 2, playerCount: 2, playedBomb: false, playedJoker: false, matchWon: false, opponentsFinished: 0, abandoned: true },
  ],
  outcome: {
    finishingOrder: ["player_0", "player_1"],
    scores: [],
    matchTarget: 21,
    matchLength: "match",
    roundsPlayed: 2,
    matchOver: false,
    matchWinnerIds: [],
    matchContinues: true,
    isDraw: false,
    recorded: true,
    voided: false,
  },
  seats: [{ seatIndex: 0, userId: "alice", vacatedBy: null, name: "Alice" }],
  opening: null,
  moveLog: [{ seat: 0, combo: null, handCounts: [1, 2] }],
};

const viaJson = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

function dealt(mode: GameMode = "free_for_all"): GameState {
  return viaJson(
    startRound(
      [
        { name: "Alice", type: "human" },
        { name: "Bob", type: "human" },
        { name: "Carl", type: "human" },
        { name: "Bot", type: "bot", personality: "besnik" },
      ],
      mode
    )
  );
}

// Every field set, none to the value a read-back would default it to: a field
// packed but dropped on the way back then differs.
function midMatch(): OnlineGameState {
  const table: Required<OnlineGameState> = {
    roomId: ROOM,
    joinCode: "QW3RTY",
    gameState: dealt("teams"),
    playerMap: { 0: "alice", 2: "carl" },
    cumulativeScores: { alice: 7, bob: 3, carl: 12, "bot:3": 4 },
    maxPlayers: 4,
    matchTarget: 31,
    matchLength: "single",
    roundsPlayed: 2,
    matchOver: true,
    ladder: { friends: [["alice", "carl"]] },
    endedByVote: true,
    roundFlags: { 0: { bomb: true, joker: false } },
    abandonedSeats: new Map([[1, "bob"]]),
    botSeatsAtStart: new Set([3]),
    releasedSeats: new Set(["bob"]),
    vacatedSeats: new Map([[1, { userId: "bob", username: "Bob", away: { rounds: 1, moves: 1 } }]]),
    weakSeats: new Set([1]),
    dealFirstSeat: 2,
    rematchVotes: new Set(["alice"]),
    endMatchVotes: new Set(["carl"]),
    spectators: new Set(["zed"]),
    moveLog: [{ seat: 1, combo: null, handCounts: [13, 13, 13, 13] }],
    replayOpening: { seq: 1, kind: "giveback", seat: 0 },
    turnDeadlineMs: 123,
    timedOut: new Set(["alice"]),
    carriedIn: new Set(["carl"]),
    lastRoundOverPayload: {} as RoundOverPayload,
    unlocked: { alice: ["first_win"] },
    matchRatings: { after: 0, deltas: { alice: 12 } },
    pendingResults: [PENDING],
    landedResults: new Set([PENDING.round]),
    roundOverDue: PENDING.round,
    seq: 41,
  };
  return table;
}

const persisted = (game: OnlineGameState) => ({ roomId: game.roomId, gameState: viaJson(toEnvelope(game)) });

function withoutMemoryOnly(game: OnlineGameState): Partial<OnlineGameState> {
  const kept: Record<string, unknown> = { ...game };
  for (const field of MEMORY_ONLY) delete kept[field];
  return kept;
}

describe("a table's round trip through active_games", () => {
  test("comes back as it left, minus the memory-only fields", () => {
    const game = midMatch();
    const back = fromEnvelope(persisted(game));
    assert.ok(back.ok, back.ok ? "" : back.reason);
    assert.deepEqual(Object.keys(game).sort(), [...PERSISTED, ...MEMORY_ONLY].sort());
    assert.deepEqual(withoutMemoryOnly(back.game), withoutMemoryOnly(game));
  });

  test("a short match comes back short, at the target it had reached", () => {
    const back = fromEnvelope(persisted({ ...midMatch(), matchLength: "short", matchTarget: 16, matchOver: false }));
    assert.ok(back.ok, back.ok ? "" : back.reason);
    assert.deepEqual([back.game.matchLength, back.game.matchTarget], ["short", 16]);
  });

  test("the memory-only fields come back empty", () => {
    const back = fromEnvelope(persisted(midMatch()));
    assert.ok(back.ok);
    assert.deepEqual(back.game.spectators, new Set());
    assert.equal(back.game.turnDeadlineMs, undefined);
    assert.equal(back.game.lastRoundOverPayload, undefined);
    assert.equal(back.game.roundOverDue, undefined);
  });

  test("a round whose results have not committed comes back known to be in the row", () => {
    const back = fromEnvelope(persisted(midMatch()));
    assert.ok(back.ok);
    assert.deepEqual(back.game.landedResults, new Set([PENDING.round]));
  });

  test("a match restored before its first round still adds up its whole rating change; one restored later claims none", () => {
    for (const [roundsPlayed, want] of [[0, { alice: 12 }], [2, undefined]] as const) {
      const back = fromEnvelope(persisted({ ...midMatch(), roundsPlayed }));
      assert.ok(back.ok);
      foldRatings(back.game, PENDING.round, { alice: 50 });
      foldRatings(back.game, PENDING.round + 1, { alice: 12 });
      assert.deepEqual(back.game.matchRatings?.deltas, want, `${roundsPlayed} rounds played`);
    }
  });

  test("a pending round that does not parse is dropped, and costs the table nothing", () => {
    const row = persisted(midMatch());
    (row.gameState as { pendingResults: unknown[] }).pendingResults.push({ round: "soon" });
    const back = fromEnvelope(row);
    assert.ok(back.ok, back.ok ? "" : back.reason);
    assert.deepEqual(back.game.pendingResults, [PENDING]);
    assert.equal(back.unreadablePendingResults, 1, "the restore says it dropped one, so its caller can report it");
  });

  test("a packed log is a copy: a move made after the snapshot does not reach it", () => {
    const game = midMatch();
    const envelope = toEnvelope(game);
    game.moveLog!.push({ seat: 2, combo: null, handCounts: [13, 13, 13, 13] });
    assert.equal(envelope.moveLog?.moves.length, 1);
  });

  test("a row with no log, or a log that does not parse, restores as a round with no replay rather than refused", () => {
    const { moveLog: _log, replayOpening: _opening, ...withoutLog } = persisted(midMatch()).gameState;
    const unreadable = [
      [{ seat: "x" }],
      { hands: [13, 13], moves: [[2]] },
      { hands: [13, 13], moves: [[0, "no_such_card"]] },
      { hands: [1, 13], moves: [[0, "3_spades", "3_hearts"]] },
    ];
    for (const gameState of [withoutLog, ...unreadable.map((moveLog) => ({ ...withoutLog, moveLog, replayOpening: { kind: "nope" } }))]) {
      const back = fromEnvelope({ roomId: ROOM, gameState });
      assert.ok(back.ok, back.ok ? "" : back.reason);
      assert.equal(back.game.moveLog, null);
      assert.equal(back.game.replayOpening, undefined);
    }
  });

  test("packs the stored shape at the current schema version", () => {
    const game = midMatch();
    assert.deepEqual(toEnvelope(game), {
      schemaVersion: GAME_SCHEMA_VERSION,
      // Cards ride as their ids alone, in hands and wherever else the state names one.
      gameState: {
        ...game.gameState,
        players: game.gameState.players.map((player) => ({ ...player, hand: player.hand.map((card) => card.id) })),
        openingCard: "3_spades",
        startReason: { ...game.gameState.startReason, card: "3_spades" },
      },
      roundFlags: game.roundFlags,
      dealFirstSeat: 2,
      joinCode: "QW3RTY",
      match: {
        playerMap: { 0: "alice", 2: "carl" },
        scores: { alice: 7, bob: 3, carl: 12, "bot:3": 4 },
        gameMode: "teams",
        matchLength: "single",
        matchTarget: 31,
        maxPlayers: 4,
        roundsPlayed: 2,
        endedByVote: true,
        matchOver: true,
        rematchVotes: ["alice"],
        ladder: { friends: [["alice", "carl"]] },
      },
      seats: {
        vacatedSeats: [[1, { userId: "bob", username: "Bob", away: { rounds: 1, moves: 1 } }]],
        releasedSeats: ["bob"],
        weakSeats: [1],
        abandonedSeats: [[1, "bob"]],
        endMatchVotes: ["carl"],
      },
      moveLog: { hands: [13, 13, 13, 13], moves: [[1]] },
      replayOpening: game.replayOpening,
      pendingResults: [{ ...PENDING, moveLog: { hands: [1, 2], moves: [[0]] } }],
      seq: 41,
    });
  });

  describe("matchOver is stored, not re-derived (a boolean round trip; the fold's own verdict is tests/server/restoredVerdict.test.ts)", () => {
    const restoredOver = (matchOver: boolean, scores: Record<string, number>) => {
      const game = midMatch();
      Object.assign(game, { endedByVote: false, matchOver, cumulativeScores: scores });
      const back = fromEnvelope(persisted(game));
      assert.ok(back.ok);
      return back.game.matchOver;
    };

    test("a stored true survives scores that look unfinished", () => {
      assert.equal(restoredOver(true, {}), true);
    });

    test("a stored false survives scores far past the target", () => {
      assert.equal(restoredOver(false, { alice: 99, bob: 0 }), false);
    });
  });

  test("an open exchange the winner cannot give back from is refused; one they can is kept", () => {
    const withExchange = (winnerHand?: GameState["players"][number]["hand"]) => {
      const game = midMatch();
      const taken = game.gameState.players[0].hand[0]!;
      if (winnerHand) game.gameState.players[0].hand = winnerHand;
      game.gameState.exchangePhase = {
        kind: "open",
        winnerIdx: 0,
        loserIdx: 1,
        cardFromLoser: taken,
      };
      return fromEnvelope(persisted(game));
    };
    assert.equal(withExchange([]).ok, false);
    assert.equal(withExchange().ok, true);
  });

  test("a newer revision's row is refused as newer, an older one as unrestorable", () => {
    const envelope = viaJson(toEnvelope(midMatch()));
    const newer = fromEnvelope({ roomId: ROOM, gameState: { ...envelope, schemaVersion: GAME_SCHEMA_VERSION + 1 } });
    assert.equal(newer.ok, false);
    assert.equal(!newer.ok && newer.newer, true);
    const older = fromEnvelope({ roomId: ROOM, gameState: { ...envelope, schemaVersion: GAME_SCHEMA_VERSION - 1 } });
    assert.equal(older.ok, false);
    assert.equal(!older.ok && older.newer, undefined);
  });
});

describe("a new table", () => {
  const room = { id: ROOM, code: "QW3RTY", gameMode: "free_for_all" as const, maxPlayers: 3 };
  const roster = [
    { seatIndex: 0, userId: "alice", username: "Alice", isBot: false },
    { seatIndex: 1, userId: "bob", username: "Bob", isBot: false },
    { seatIndex: 2, userId: "bot:2", username: "Bot", isBot: true, personality: "besnik" as const },
  ];

  test("seats the roster and starts a match from nothing", () => {
    const game = newTable(room, roster);
    assert.equal(game.roomId, ROOM);
    assert.equal(game.joinCode, "QW3RTY");
    assert.deepEqual(game.playerMap, { 0: "alice", 1: "bob" });
    assert.deepEqual(game.botSeatsAtStart, new Set([2]));
    assert.equal(game.gameState.players.length, 3);
    assert.deepEqual(game.cumulativeScores, {});
    assert.equal(game.matchTarget, firstTargetFor(3, "match"));
    assert.equal(game.matchLength, DEFAULT_MATCH_LENGTH);
    assert.equal(game.roundsPlayed, 0);
    assert.equal(game.matchOver, false);
    assert.deepEqual(game.moveLog, []);
    assert.equal(game.dealFirstSeat, 0, "a fresh match deals from seat 0");
  });

  test("a short match opens at its own first target", () => {
    const game = newTable(room, roster, undefined, "short");
    assert.deepEqual([game.matchLength, game.matchTarget], ["short", 7]);
  });

  test("deals each roster entry as the player they are", () => {
    const { players } = newTable(room, roster).gameState;
    assert.deepEqual(
      players.map((p) => [p.name, p.type]),
      [["Alice", "human"], ["Bob", "human"], ["Bot", "bot"]]
    );
    assert.equal(players[2].personality, "besnik");
    assert.equal(players[0].personality, undefined);
  });

  test("carries the previous match's scores, target and length, and the format asked for wins", () => {
    const previous = onlineTable({
      roomId: ROOM,
      cumulativeScores: { alice: 40 },
      matchTarget: 41,
      matchLength: "single",
      roundsPlayed: 5,
      matchOver: true,
      gameState: dealt(),
    });
    const carried = newTable(room, roster, previous);
    assert.deepEqual(carried.cumulativeScores, { alice: 40 });
    assert.equal(carried.matchTarget, 41);
    assert.equal(carried.matchLength, "single");
    assert.equal(carried.roundsPlayed, 5);
    assert.equal(carried.matchOver, true);
    assert.equal(newTable(room, roster, previous, "match").matchLength, "match");
  });
});

describe("a new match at a standing table", () => {
  const room = { id: ROOM, code: "QW3RTY", gameMode: "free_for_all" as const, maxPlayers: 3 };
  const seated = [
    { seatIndex: 0, userId: "alice", username: "Alice", isBot: false },
    { seatIndex: 1, userId: "bob", username: "Bob", isBot: false },
    { seatIndex: 2, userId: "carl", username: "Carl", isBot: false },
  ];
  const finished = (): OnlineGameState => {
    const gameState = viaJson(
      startRound(seated.map((r) => ({ name: r.username, type: "human" as const })), "free_for_all")
    );
    gameState.roundOver = true;
    gameState.finishingOrder = ["player_1", "player_2", "player_0"];
    return onlineTable({
      roomId: ROOM,
      gameState,
      playerMap: { 0: "alice", 1: "bob", 2: "carl" },
      matchOver: true,
    });
  };
  const reseated = (rows: typeof seated) => rows.map((r, seatIndex) => ({ ...r, seatIndex }));

  test("opens with the exchange between the last match's winner and loser, at their new seats", () => {
    const { exchangePhase } = newTable(room, reseated([seated[1], seated[0], seated[2]]), finished()).gameState;
    assert.equal(exchangePhase?.winnerIdx, 0);
    assert.equal(exchangePhase?.loserIdx, 1);
  });

  test("opens with the exchange when the loser sits in the first seat", () => {
    const { exchangePhase } = newTable(room, reseated(seated), finished()).gameState;
    assert.equal(exchangePhase?.winnerIdx, 1);
    assert.equal(exchangePhase?.loserIdx, 0);
  });

  test("keeps the last match's uncommitted rounds, in the collections its commit removes them from, and its send order", () => {
    const previous = { ...finished(), pendingResults: [{ round: 7 } as never], landedResults: new Set([7]), seq: 41 };
    const next = newTable(room, reseated(seated), previous);
    assert.equal(next.pendingResults, previous.pendingResults);
    assert.equal(next.landedResults, previous.landedResults);
    assert.equal(next.seq, 41);
  });

  test("deals the 3♠ opening when the winner left the table", () => {
    const dan = { seatIndex: 2, userId: "dan", username: "Dan", isBot: false };
    const { gameState } = newTable(room, reseated([seated[0], seated[2], dan]), finished());
    assert.equal(gameState.exchangePhase, undefined);
    assert.equal(gameState.startReason?.type, "start_card");
  });

  test("deals the 3♠ opening when the loser left the table", () => {
    const dan = { seatIndex: 2, userId: "dan", username: "Dan", isBot: false };
    const { gameState } = newTable(room, reseated([seated[1], seated[2], dan]), finished());
    assert.equal(gameState.startReason?.type, "start_card");
  });

  test("deals the 3♠ opening when the last round was not played out to the last seat", () => {
    const previous = finished();
    previous.gameState.finishingOrder = ["player_1", "player_2"];
    const { gameState } = newTable(room, reseated([seated[1], seated[0], seated[2]]), previous);
    assert.equal(gameState.exchangePhase, undefined);
    assert.equal(gameState.startReason?.type, "start_card");
  });

  test("deals the 3♠ opening when a finisher's seat is held by no one the table knows", () => {
    const base = finished();
    base.gameState.finishingOrder = ["player_0", "player_1", "player_2"];
    const previous = { ...base, playerMap: { 1: "bob", 2: "carl" } };
    const { gameState } = newTable(room, reseated([seated[0], seated[1], seated[2]]), previous);
    assert.equal(gameState.exchangePhase, undefined);
    assert.equal(gameState.startReason?.type, "start_card");
  });
});
