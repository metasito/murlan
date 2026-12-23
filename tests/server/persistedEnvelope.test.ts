// tests/server/persistedEnvelope.test.ts — the stored game_state blob is the whole
// row, and reading it back is a trust boundary.
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { useMemoryTableStores } from "../helpers/memoryTableStores.ts";
import { rehydrateClaimed } from "../helpers/heldRoom.ts";
import { recordingRuntime } from "../helpers/recordingRuntime.ts";
import {
  GAME_SCHEMA_VERSION,
  OLDEST_GAME_SCHEMA_VERSION,
  packPersistedState,
  persistedEnvelopeSchema,
  persistedMatchSchema,
  unpackPersistedState,
  type RoundFlags,
  type PersistedMatch,
  type PersistedSeats,
} from "../../shared/persistedEnvelope.ts";
import { parseGameState } from "../../shared/gameStateSchema.ts";
import { actingSeat, applyMove } from "../../lib/game/gameEngine.ts";
import { chooseMove } from "../../lib/game/autoMove.ts";
import { visibleExchangePhase } from "../../server/game/onlineGameLogic.ts";
import { card, seat, state } from "../support/game.ts";

const gameState = state({ currentTurnIndex: 2, gameMode: "teams" });
const flags: RoundFlags = { 0: { bomb: true, joker: false }, 3: { bomb: false, joker: true } };
const match: PersistedMatch = {
  playerMap: { 0: "alice", 3: "dan" },
  scores: { alice: 7, dan: 12 },
  gameMode: "free_for_all",
  matchLength: "match",
  matchTarget: 21,
  maxPlayers: 4,
  roundsPlayed: 2,
  endedByVote: true,
  matchOver: true,
  rematchVotes: ["alice"],
  ladder: { friends: [["alice", "dan"]] },
};

const seats: PersistedSeats = {
  vacatedSeats: [[1, { userId: "bob", username: "Bob", away: { rounds: 2, moves: null } }]],
  releasedSeats: ["bob"],
  weakSeats: [1],
  abandonedSeats: [[1, "bob"]],
  endMatchVotes: ["dan"],
};

const NO_SEATS: PersistedSeats = { vacatedSeats: [], releasedSeats: [], weakSeats: [], abandonedSeats: [], endMatchVotes: [] };

const JOIN_CODE = "QW3RTY";

const pack = (over: Partial<PersistedMatch> = {}, seatsOver: Partial<PersistedSeats> = {}) =>
  packPersistedState(gameState, flags, 3, JOIN_CODE, { ...match, ...over }, { ...seats, ...seatsOver });

/** The restored side of a round trip, or a failure naming the rejection. */
function restore(persisted: unknown) {
  const result = unpackPersistedState(persisted);
  assert.ok(result.ok, `refused: ${result.ok ? "" : result.reason}`);
  return result;
}

describe("persisted game_state envelope", () => {
  test("a round trip preserves seats, scores, target and length", () => {
    const restored = restore(pack());
    assert.deepEqual(restored.match, match);
  });

  test("round flags and the deal rotation survive a round trip", () => {
    const restored = restore(pack());
    assert.deepEqual(restored.roundFlags, flags);
    assert.equal(restored.dealFirstSeat, 3);
  });

  test("the join code survives a round trip", () => {
    // A cold-start rejoin draws the room screen from this when the `rooms`
    // row is gone; without it there is no six-character code to show.
    assert.equal(restore(pack()).joinCode, JOIN_CODE);
  });

  test("the vacate bookkeeping survives a round trip", () => {
    // Without these four a restart voids every vacated seat: no reclaim, no
    // end-match vote, no abandonment recorded, and the takeover plays at full
    // strength (#958, docs/GAME-RULES.md § Decisions).
    assert.deepEqual(restore(JSON.parse(JSON.stringify(pack()))).seats, seats);
  });

  test("a row written before the seat block existed restores as empty", () => {
    // The same GAME_SCHEMA_VERSION on purpose: a bump would dispose every live
    // table at the deploy that ships the fix.
    const { seats: _dropped, ...older } = pack();
    const restored = restore({ ...older, schemaVersion: GAME_SCHEMA_VERSION });
    assert.deepEqual(restored.seats, NO_SEATS);
  });

  test("the votes cast before the restore survive a round trip", () => {
    const restored = restore(JSON.parse(JSON.stringify(pack())));
    assert.deepEqual(restored.match.rematchVotes, ["alice"]);
    assert.deepEqual(restored.seats.endMatchVotes, ["dan"]);
  });

  test("the engine state comes back byte-for-byte, with no envelope fields on it", () => {
    // The restored state is broadcast to every client and compared against
    // engine output — a stray schemaVersion or roundFlags on it is a real bug.
    const restored = restore(pack());
    assert.deepEqual(restored.gameState, gameState);
  });

  test("a one-way exchange, with nothing handed back, restores as it was and the loser takes the next move", () => {
    const oneWay = state({
      players: [seat(0, [card("K", "clubs"), card("A", "spades")]), seat(1, [card("4", "clubs")])],
      currentTurnIndex: 1,
      lastPlayedBy: 1,
      openingCard: null,
      exchangePhase: { kind: "settled", winnerIdx: 0, loserIdx: 1, cardFromLoser: card("A", "spades"), settledAt: 7 },
    });
    const back = restore(packPersistedState(oneWay, flags, 0, JOIN_CODE, match, seats));
    assert.deepEqual(back.gameState, oneWay);
    const move = chooseMove(back.gameState, actingSeat(back.gameState), "floor");
    assert.deepEqual(move, { kind: "play", cardIds: ["4_clubs"] });
  });

  test("the match's game mode does not overwrite the round's", () => {
    // GameState carries its own gameMode. A flat envelope would have the two
    // share a key, and the round on the table would come back a different game.
    const restored = restore(pack({ gameMode: "free_for_all" }));
    assert.equal(restored.gameState.gameMode, "teams");
    assert.equal(restored.match.gameMode, "free_for_all");
  });

  test("packing does not mutate the caller's game state", () => {
    const original = { ...gameState };
    packPersistedState(gameState, flags, 0, JOIN_CODE, match, seats);
    assert.deepEqual(gameState, original);
  });

  test("the envelope carries the version a stale row is detected by", () => {
    assert.equal(pack().schemaVersion, GAME_SCHEMA_VERSION);
  });

  test("the schemas are the envelope's only field declaration", () => {
    // The write side is held to the same shape the read side parses: a field
    // added to one and not the other breaks here, at test time, instead of at
    // cold-start restore.
    assert.deepEqual(
      ["schemaVersion", ...Object.keys(persistedEnvelopeSchema.shape)],
      Object.keys(pack()),
    );
    assert.deepEqual(Object.keys(persistedMatchSchema.shape), Object.keys(match));
  });
});

describe("a row an older revision wrote, through the same gate", () => {
  const THREE_SPADES = { id: "3_spades", suit: "spades", rank: "3", isJoker: false };
  for (const [version, openingCard] of [[5, null], [6, THREE_SPADES]] as const) {
    test(`a version-${version} row restores whole, its opening card carried over, and takes a legal move`, () => {
      const raw = JSON.parse(readFileSync(new URL(`../fixtures/activeGames.v${version}.json`, import.meta.url), "utf8"));
      assert.equal(raw.schemaVersion, version);
      assert.ok(OLDEST_GAME_SCHEMA_VERSION <= version && version < GAME_SCHEMA_VERSION);
      const back = restore(raw);
      const { firstPlayMade: _played, startCard: _start, trickWinner: _closed, ...kept } = raw.gameState;
      assert.deepEqual(back.gameState, { ...kept, openingCard });
      assert.deepEqual(back.match.playerMap, raw.match.playerMap);
      assert.equal(back.dealFirstSeat, raw.dealFirstSeat);
      const seat = actingSeat(back.gameState);
      const move = chooseMove(back.gameState, seat, "floor");
      assert.ok(move, "no move for the seat on move");
      assert.ok(applyMove(back.gameState, seat, move).ok, "the engine refused the move");
    });
  }

  for (const [name, kind, moveKind] of [["open", "open", "giveback"], ["twoJokers", "twoJokers", "play"]] as const) {
    test(`a version-7 row packed mid-exchange (${name}) restores as the phase union and takes the legal move`, () => {
      const raw = JSON.parse(readFileSync(new URL(`../fixtures/activeGames.v7.${name}.json`, import.meta.url), "utf8"));
      assert.equal(raw.schemaVersion, 7);
      const back = restore(raw);
      const { active: _active, twoJokerException: _jokers, ...phase } = raw.gameState.exchangePhase;
      assert.deepEqual(back.gameState, { ...raw.gameState, exchangePhase: { kind, ...phase } });
      const seat = actingSeat(back.gameState);
      assert.equal(seat, phase.winnerIdx);
      const move = chooseMove(back.gameState, seat, "floor");
      assert.equal(move?.kind, moveKind);
      assert.ok(applyMove(back.gameState, seat, move!).ok, "the engine refused the move");
    });
  }

  test("a version-7 row packed just after a giveback restores settled, inside its ceremony, and takes the next move", () => {
    const raw = JSON.parse(readFileSync(new URL("../fixtures/activeGames.v7.settled.json", import.meta.url), "utf8"));
    assert.equal(raw.schemaVersion, 7);
    const back = restore(raw);
    const { active: _active, twoJokerException: _jokers, ...phase } = raw.gameState.exchangePhase;
    assert.deepEqual(back.gameState, { ...raw.gameState, exchangePhase: { kind: "settled", ...phase } });
    const watcher = [0, 1, 2, 3].find((s) => s !== phase.winnerIdx && s !== phase.loserIdx)!;
    const view = visibleExchangePhase(back.gameState.exchangePhase, watcher, phase.settledAt + 1);
    assert.deepEqual(view, { kind: "settled", winnerIdx: phase.winnerIdx, loserIdx: phase.loserIdx, cardToLoser: phase.cardToLoser });
    const seat = actingSeat(back.gameState);
    assert.equal(seat, phase.loserIdx);
    const move = chooseMove(back.gameState, seat, "floor");
    assert.equal(move?.kind, "play");
    assert.ok(applyMove(back.gameState, seat, move!).ok, "the engine refused the move");
  });

  /** A row stored before version 16 keeps its vacancies, unmarked. */
  const unmarked = (seats: { vacatedSeats: [number, object][] }) => {
    assert.ok(seats.vacatedSeats.length > 0, "the capture holds a vacancy written before the mark");
    return { ...seats, vacatedSeats: seats.vacatedSeats.map(([seat, vacated]) => [seat, { ...vacated, away: null }]) };
  };

  test("a version-13 row, written before votes were stored, restores whole with none cast", () => {
    const raw = JSON.parse(readFileSync(new URL("../fixtures/activeGames.v13.json", import.meta.url), "utf8"));
    assert.equal(raw.schemaVersion, 13);
    assert.ok(OLDEST_GAME_SCHEMA_VERSION <= 13 && 13 < GAME_SCHEMA_VERSION);
    const back = restore(raw);
    assert.deepEqual(back.match, { ...raw.match, rematchVotes: [], ladder: null });
    assert.deepEqual(back.seats, { ...unmarked(raw.seats), endMatchVotes: [] });
  });

  test("a version-14 row, written before the short match, restores whole", () => {
    const raw = JSON.parse(readFileSync(new URL("../fixtures/activeGames.v14.json", import.meta.url), "utf8"));
    assert.equal(raw.schemaVersion, 14);
    assert.ok(OLDEST_GAME_SCHEMA_VERSION <= 14 && 14 < GAME_SCHEMA_VERSION);
    const back = restore(raw);
    assert.deepEqual(back.match, { ...raw.match, ladder: null });
    assert.deepEqual(back.seats, unmarked(raw.seats));
  });

  test("a version-15 row, written before the away mark, restores whole with its vacancies unmarked", () => {
    const raw = JSON.parse(readFileSync(new URL("../fixtures/activeGames.v15.json", import.meta.url), "utf8"));
    assert.equal(raw.schemaVersion, 15);
    assert.ok(OLDEST_GAME_SCHEMA_VERSION <= 15 && 15 < GAME_SCHEMA_VERSION);
    const back = restore(raw);
    assert.deepEqual(back.match, { ...raw.match, ladder: null });
    assert.deepEqual(back.seats, unmarked(raw.seats));
  });

  test("a version-16 row, written before a match said what it counts for, restores whole and unranked", () => {
    const raw = JSON.parse(readFileSync(new URL("../fixtures/activeGames.v16.json", import.meta.url), "utf8"));
    assert.equal(raw.schemaVersion, 16);
    assert.ok(OLDEST_GAME_SCHEMA_VERSION <= 16 && 16 < GAME_SCHEMA_VERSION);
    const back = restore(raw);
    assert.deepEqual(back.match, { ...raw.match, ladder: null });
    assert.ok(raw.pendingResults.length > 0);
    assert.deepEqual(back.pendingResults, raw.pendingResults.map((entry: object) => ({ ...entry, ladder: null })));
  });

  test("a row of this version in the older shape is refused, not read as one", () => {
    const raw = JSON.parse(readFileSync(new URL("../fixtures/activeGames.v6.json", import.meta.url), "utf8"));
    const result = unpackPersistedState({ ...raw, schemaVersion: GAME_SCHEMA_VERSION });
    assert.equal(result.ok, false);
    assert.match(result.ok ? "" : result.reason, /game state openingCard/);
  });

  test("a row of this version holding the older exchange flags is refused, not read as one", () => {
    const raw = JSON.parse(readFileSync(new URL("../fixtures/activeGames.v7.open.json", import.meta.url), "utf8"));
    const result = unpackPersistedState({ ...raw, schemaVersion: GAME_SCHEMA_VERSION });
    assert.equal(result.ok, false);
    assert.match(result.ok ? "" : result.reason, /game state exchangePhase/);
  });

  test("a version-5 row is still held to parseGameState", () => {
    const raw = JSON.parse(readFileSync(new URL("../fixtures/activeGames.v5.json", import.meta.url), "utf8"));
    delete raw.gameState.playedRanks;
    const result = unpackPersistedState(raw);
    assert.equal(result.ok, false);
    assert.match(result.ok ? "" : result.reason, /game state playedRanks/);
  });
});

describe("rows the restore path refuses", () => {
  /** The rejection reason, or a failure if the row was restored instead. */
  function refusal(persisted: unknown): string {
    const result = unpackPersistedState(persisted);
    assert.equal(result.ok, false, "restored a row that should have been refused");
    return result.ok ? "" : result.reason;
  }

  test("a row at the previous version", () => {
    // Every field moved into the envelope by this bump is absent from a
    // version-1 row, so half of it would restore as undefined.
    assert.match(refusal({ ...pack(), schemaVersion: 1 }), /schema version 1/);
  });

  test("a row a newer revision wrote is refused and kept; an older one is deleted", async (t) => {
    const newer = `version-${GAME_SCHEMA_VERSION + 1}`;
    const older = `version-${OLDEST_GAME_SCHEMA_VERSION - 1}`;
    const { rows } = useMemoryTableStores(t, {
      rows: [
        [newer, { ...pack(), schemaVersion: GAME_SCHEMA_VERSION + 1 }],
        [older, { ...pack(), schemaVersion: OLDEST_GAME_SCHEMA_VERSION - 1 }],
      ],
    });

    assert.equal(await rehydrateClaimed(t, recordingRuntime().rt, newer, null), "newer");
    assert.ok(rows.has(newer), "a newer revision's live row was deleted");
    assert.equal(await rehydrateClaimed(t, recordingRuntime().rt, older, null), "unrestorable");
    assert.ok(!rows.has(older), "the older row was not deleted, so the check above proves nothing");
  });

  test("a row with no version stamp at all", () => {
    assert.match(refusal({ ...gameState }), /schema version undefined/);
    assert.match(refusal(null), /not an object/);
    assert.match(refusal("{}"), /not an object/);
  });

  test("a non-numeric score", () => {
    assert.match(refusal(pack({ scores: { alice: "7" } as never })), /scores/);
    assert.match(refusal(pack({ scores: { alice: NaN } })), /scores/);
    assert.match(refusal(pack({ scores: null as never })), /scores/);
  });

  test("an unexpected game mode or match length", () => {
    assert.match(refusal(pack({ gameMode: "solo" as never })), /game mode solo/);
    assert.match(refusal(pack({ matchLength: "best_of_3" as never })), /match length/);
  });

  test("a missing match verdict", () => {
    assert.match(refusal(pack({ matchOver: undefined as never })), /match verdict/);
    assert.match(refusal(pack({ matchOver: "yes" as never })), /match verdict/);
  });

  test("a missing or nonsensical match target or table size", () => {
    assert.match(refusal(pack({ matchTarget: 0 })), /match target/);
    assert.match(refusal(pack({ matchTarget: undefined as never })), /match target/);
    assert.match(refusal(pack({ maxPlayers: -1 })), /max players/);
  });

  test("a missing engine state, round flags, deal rotation or match block", () => {
    assert.match(refusal({ ...pack(), gameState: null }), /game state/);
    assert.match(refusal({ ...pack(), roundFlags: undefined }), /round flags/);
    assert.match(refusal({ ...pack(), dealFirstSeat: "3" }), /deal rotation/);
    assert.match(refusal({ ...pack(), match: undefined }), /match state/);
  });

  test("an open exchange whose winner has nothing to give back, for parseGameState's reason", () => {
    const unsatisfiable = state({
      players: [seat(0, []), seat(1, [card("4", "clubs")])],
      openingCard: null,
      exchangePhase: { kind: "open", winnerIdx: 0, loserIdx: 1, cardFromLoser: card("A", "spades") },
    });
    const verdict = parseGameState(unsatisfiable);
    assert.equal(verdict.ok, false);
    assert.equal(refusal(packPersistedState(unsatisfiable, flags, 0, JOIN_CODE, match, seats)), verdict.ok ? "" : verdict.reason);
  });

  test("an engine state the engine could not have written", () => {
    const { playedRanks: _dropped, ...untallied } = gameState;
    assert.match(refusal({ ...pack(), gameState: untallied }), /game state playedRanks/);
    assert.match(refusal({ ...pack(), gameState: { ...gameState, players: [{ id: "player_0" }] } }), /game state players\.0/);
    assert.match(refusal({ ...pack(), roundFlags: { 0: { bomb: "yes" } } }), /round flags/);
  });

  test("a missing join code", () => {
    assert.match(refusal({ ...pack(), joinCode: undefined }), /join code/);
    assert.match(refusal({ ...pack(), joinCode: "" }), /join code/);
  });

  test("a seat map entry that is not a seat is dropped, not restored", () => {
    // The map decides whose cards a rejoining player is sent, so an entry it
    // cannot read must not survive as one it can.
    const restored = restore(pack({ playerMap: { 0: "alice", x: "bob", 1: 42 } as never }));
    assert.deepEqual(restored.match.playerMap, { 0: "alice" });
  });

  test("a malformed seat block degrades to empty rather than refusing the row", () => {
    // The row is attacker-influenced through gameplay, and a throw here loses
    // the whole table rather than one courtesy.
    assert.deepEqual(restore({ ...pack(), seats: "nonsense" }).seats, NO_SEATS);
  });

  test("a vote entry the restore path cannot read is dropped, and the rest are kept", () => {
    const restored = restore(pack({ rematchVotes: ["alice", 7, null] as never }, { endMatchVotes: [{}, "dan"] as never }));
    assert.deepEqual(restored.match.rematchVotes, ["alice"]);
    assert.deepEqual(restored.seats.endMatchVotes, ["dan"]);
    assert.deepEqual(restore(pack({ rematchVotes: "alice" as never })).match.rematchVotes, []);
  });

  test("a seat entry the restore path cannot read is dropped, not restored", () => {
    const restored = restore(
      pack({}, {
        vacatedSeats: [
          [1, { userId: "bob", username: "Bob", away: { rounds: 2, moves: null } }],
          ["x", { userId: "eve", username: "Eve", away: { rounds: 0, moves: 0 } }],
          [2, { userId: 7, username: "Eve", away: { rounds: 0, moves: 0 } }],
          [3],
        ] as never,
        releasedSeats: ["bob", 42] as never,
        weakSeats: [1, "2", -1, 1.5] as never,
        abandonedSeats: [[1, "bob"], [2, null]] as never,
      }),
    );
    assert.deepEqual(restored.seats, seats);
  });

  test("a vacancy whose away mark cannot be read stays reclaimable, unmarked", () => {
    const restored = restore(
      pack({}, {
        vacatedSeats: [
          [4, { userId: "fae", username: "Fae" }],
          [5, { userId: "gus", username: "Gus", away: { rounds: -1, moves: 0 } }],
          [6, { userId: "hal", username: "Hal", away: { rounds: 0, moves: 1.5 } }],
          [7, { userId: "ida", username: "Ida", away: { rounds: 3, moves: 12 } }],
        ] as never,
      }),
    );
    assert.deepEqual(restored.seats.vacatedSeats, [
      [4, { userId: "fae", username: "Fae", away: null }],
      [5, { userId: "gus", username: "Gus", away: null }],
      [6, { userId: "hal", username: "Hal", away: null }],
      [7, { userId: "ida", username: "Ida", away: { rounds: 3, moves: 12 } }],
    ]);
  });
});
