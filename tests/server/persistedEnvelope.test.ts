// tests/server/persistedEnvelope.test.ts — the stored game_state blob is the whole
// row, and reading it back is a trust boundary.
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { useMemoryTableStores } from "../helpers/memoryTableStores.ts";
import { rehydrateClaimed } from "../helpers/heldRoom.ts";
import { NO_SEATS } from "../helpers/duelRow.ts";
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
import { actingSeat, buildCombination } from "../../lib/game/gameEngine.ts";
import { chooseMove } from "../../lib/game/autoMove.ts";
import { card, joker, seat, state } from "../support/game.ts";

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
    // strength (#958, docs/product/GAME-RULES.md § Decisions).
    assert.deepEqual(restore(JSON.parse(JSON.stringify(pack()))).seats, seats);
  });

  test("a row without the seat block restores as empty", () => {
    const { seats: _dropped, ...withoutSeats } = pack();
    assert.deepEqual(restore(withoutSeats).seats, NO_SEATS);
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

  test("cards are stored as ids and replay moves as tuples, and come back whole from every place a card sits", () => {
    const pair = buildCombination([card("9", "hearts"), card("9", "spades")])!;
    const settled = state({
      players: [
        seat(0, [card("K", "clubs"), joker("colored"), card("3", "spades")]),
        seat(1, [card("4", "clubs")]),
        seat(2, []),
        seat(3, []),
      ],
      lastPlayedCombination: pair,
      openingCard: card("3", "spades"),
      startReason: { type: "start_card", card: card("3", "spades"), playerIdx: 1 },
      exchangePhase: {
        kind: "settled",
        winnerIdx: 0,
        loserIdx: 1,
        cardFromLoser: card("A", "spades"),
        cardToLoser: card("5", "diamonds"),
        settledAt: 7,
      },
    });
    const pending = {
      round: 1_790_000_000_000,
      finishedAt: 1_790_000_000_000,
      gameMode: "free_for_all" as const,
      ladder: null,
      results: [],
      outcome: {
        finishingOrder: ["player_0"],
        scores: [],
        matchTarget: 21,
        matchLength: "match" as const,
        roundsPlayed: 1,
        matchOver: false,
        matchWinnerIds: [],
        matchContinues: true,
        isDraw: false,
        recorded: true,
        voided: false,
      },
      seats: [],
      opening: null,
      moveLog: [
        { seat: 0, combo: pair, handCounts: [3, 1, 0, 0] },
        { seat: 1, combo: null, handCounts: [3, 1, 0, 0] },
      ],
    };
    const packed = packPersistedState(settled, flags, 0, JOIN_CODE, match, seats, { moveLog: pending.moveLog, replayOpening: null }, [pending]);
    assert.deepEqual(packed.gameState.players[0]?.hand, ["K_clubs", "joker_colored", "3_spades"]);
    assert.deepEqual(packed.gameState.lastPlayedCombination, { type: "pair", cards: ["9_hearts", "9_spades"], strength: pair.strength });
    assert.equal(packed.gameState.openingCard, "3_spades");
    assert.equal(packed.gameState.startReason?.card, "3_spades");
    assert.deepEqual(packed.gameState.exchangePhase, {
      kind: "settled", winnerIdx: 0, loserIdx: 1, cardFromLoser: "A_spades", cardToLoser: "5_diamonds", settledAt: 7,
    });
    assert.deepEqual(packed.moveLog, { hands: [5, 1, 0, 0], moves: [[0, "9_hearts", "9_spades"], [1]] });
    const back = restore(JSON.parse(JSON.stringify(packed)));
    assert.deepEqual(back.gameState, settled);
    assert.deepEqual(back.moveLog, pending.moveLog);
    assert.deepEqual(back.pendingResults, [pending]);
  });

  test("a card packs as its id alone, and a card stored whole is refused, in a hand or wherever else it sits", () => {
    const odd = { id: "custom", suit: "hearts" as const, rank: "3" as const, isJoker: false };
    const held = state({ players: [seat(0, [odd]), seat(1, []), seat(2, []), seat(3, [])] });
    const packed = packPersistedState(held, flags, 0, JOIN_CODE, match, seats);
    assert.deepEqual(packed.gameState.players[0]?.hand, ["custom"], "packing keeps the id and nothing else");
    assert.equal(unpackPersistedState(JSON.parse(JSON.stringify(packed))).ok, false, "an id no deck card has is refused");

    const whole = JSON.parse(JSON.stringify(pack()));
    whole.gameState.players[0].hand = [card("4", "clubs")];
    const refusedHand = unpackPersistedState(whole);
    assert.equal(refusedHand.ok, false);
    assert.match(refusedHand.ok ? "" : refusedHand.reason, /game state players\.0\.hand/);

    const wholeOpening = JSON.parse(JSON.stringify(pack()));
    wholeOpening.gameState.openingCard = card("3", "spades");
    const refusedOpening = unpackPersistedState(wholeOpening);
    assert.equal(refusedOpening.ok, false, "a whole opening card is not read as one, nor as none");
    assert.match(refusedOpening.ok ? "" : refusedOpening.reason, /game state openingCard/);
  });

  test("a replay move stored as a combination object costs only the replay", () => {
    const logged = JSON.parse(JSON.stringify(pack()));
    logged.moveLog = { hands: [2, 1, 1, 1], moves: [[0, { type: "single", cards: ["7_clubs"], strength: 999 }]] };
    assert.equal(restore(logged).moveLog, null);
  });

  test("a compact row naming a card that does not exist is refused, and a replay move that does not rebuild costs only the replay", () => {
    const packed = JSON.parse(JSON.stringify(pack()));
    packed.gameState.players[0].hand = ["3_nowhere"];
    const refused = unpackPersistedState(packed);
    assert.equal(refused.ok, false);
    assert.match(refused.ok ? "" : refused.reason, /game state players\.0\.hand/);

    const logged = JSON.parse(JSON.stringify(pack()));
    for (const move of [[0, "3_nowhere"], [1, "4_clubs", "5_diamonds"]]) {
      logged.moveLog = { hands: [2, 3, 1, 1], moves: [move] };
      assert.equal(restore(logged).moveLog, null, "a move that is not a combination is no replay, never a refused table");
    }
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

describe("a row in an older stored shape, at this version", () => {
  test("opening flags in place of openingCard are refused, not read as one", () => {
    const raw = JSON.parse(JSON.stringify(pack()));
    delete raw.gameState.openingCard;
    Object.assign(raw.gameState, { firstPlayMade: true, trickWinner: null });
    const result = unpackPersistedState(raw);
    assert.equal(result.ok, false);
    assert.match(result.ok ? "" : result.reason, /game state openingCard/);
  });

  test("exchange flags in place of the phase's kind are refused, not read as one", () => {
    const raw = JSON.parse(JSON.stringify(pack()));
    raw.gameState.exchangePhase = { active: true, winnerIdx: 0, loserIdx: 1, cardFromLoser: "A_spades", twoJokerException: false };
    const result = unpackPersistedState(raw);
    assert.equal(result.ok, false);
    assert.match(result.ok ? "" : result.reason, /game state exchangePhase/);
  });
});

describe("rows the restore path refuses", () => {
  /** The rejection reason, or a failure if the row was restored instead. */
  function refusal(persisted: unknown): string {
    const result = unpackPersistedState(persisted);
    assert.equal(result.ok, false, "restored a row that should have been refused");
    return result.ok ? "" : result.reason;
  }

  test("an older row the chain reaches goes through every step from its version, then the parse", () => {
    const row = pack();
    const { joinCode, ...rest } = row;
    const old = { ...rest, schemaVersion: OLDEST_GAME_SCHEMA_VERSION };
    const steps = [
      (r: Record<string, unknown>) => ({ ...r, code: r.code ?? "first-step" }),
      (r: Record<string, unknown>) => ({ ...r, joinCode: r.code }),
    ];
    const restored = unpackPersistedState(old, steps);
    assert.equal(restored.ok && restored.joinCode, "first-step");
    const half = unpackPersistedState({ ...old, schemaVersion: OLDEST_GAME_SCHEMA_VERSION + 1, code: "second-step" }, steps);
    assert.equal(half.ok && half.joinCode, "second-step");
    assert.deepEqual(unpackPersistedState(old, [() => { throw new Error("x"); }]), {
      ok: false,
      reason: `schema version ${OLDEST_GAME_SCHEMA_VERSION} could not be upgraded`,
    });
  });

  test("a match of version 1 past its first round, already rated round by round, is not rated again at its end", () => {
    const row = pack();
    const ladder = (roundsPlayed: number) => {
      const restored = unpackPersistedState({ ...row, schemaVersion: 1, match: { ...row.match, roundsPlayed, ladder: { friends: [] } } });
      return restored.ok ? restored.match.ladder : "refused";
    };
    assert.deepEqual([ladder(0), ladder(2)], [{ friends: [] }, null]);
  });

  test("a row below the oldest version read", () => {
    assert.match(refusal({ ...pack(), schemaVersion: OLDEST_GAME_SCHEMA_VERSION - 1 }), new RegExp(`schema version ${OLDEST_GAME_SCHEMA_VERSION - 1}`));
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
