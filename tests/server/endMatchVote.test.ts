// #850 clause 8: once a seat has been vacated, any remaining player may call a
// unanimous, penalty-free vote to end the match. Reuses the rematch gate's
// own unanimity/abstention shape (`votesUnanimous`, the same formula
// `rematchAnswered` uses) rather than a second vote mechanism — the seats a
// vote counts against is `Object.keys(playerMap).length`, so a bot or a
// vacated seat (neither ever in playerMap) abstains by construction.
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { recordingRuntime } from "../helpers/recordingRuntime.ts";
import { heldRoom } from "../helpers/heldRoom.ts";
import type { TableRuntime } from "../../server/game/tableRuntime.ts";
import { rehydrateGame } from "../../server/game/tableLifecycle.ts";
import { announceRejoin } from "../../server/socket/socketTable.ts";
import { applyOrForward } from "../../server/game/tableRouter.ts";
import { vacateSeat } from "../../server/game/gameTurn.ts";
import { activeGames } from "../../server/game/gameRoom.ts";
import { useMemoryTableStores } from "../helpers/memoryTableStores.ts";
import { clearRoomTimers } from "../../server/game/gameTimers.ts";
import { GameVoteSchema } from "../../shared/socketSchemas.ts";
import type { OnlineGameState } from "../../server/game/gameRoom.ts";
import { onlineTable } from "../helpers/onlineTable.ts";
import type { RoundOverPayload } from "../../shared/protocol.ts";
import type { GameState, Player } from "../../lib/game/gameEngine.ts";
import { refuse } from "../../server/shared/refusal.ts";
import { aThreePlayed } from "../support/game.ts";
import { unpackPersistedState } from "../../shared/persistedEnvelope.ts";
import { eventually } from "../helpers/client.ts";

const ROOM = "end-match-vote-room";

function player(id: string, name: string, type: Player["type"] = "human"): Player {
  return { id, name, hand: [], type };
}

function baseGame(overrides: Partial<OnlineGameState>): OnlineGameState {
  return onlineTable({ roomId: ROOM, roundsPlayed: 2, ...overrides });
}

function midRoundOneVacated(): GameState {
  return {
    players: [
      player("p0", "Alice"),
      player("p1", "Drita", "bot"), // vacated
      player("p2", "Carl"),
      player("p3", "Dee"),
    ],
    currentTurnIndex: 0,
    lastPlayedCombination: null,
    lastPlayedBy: -1,
    passCount: 0,
    gameMode: "free_for_all",
    roundOver: false,
    finishingOrder: [],
    openingCard: null,
    playedRanks: aThreePlayed(),
    lastMove: { seq: 0, kind: "deal" },
  };
}

function stubIo() {
  const { rt, sent } = recordingRuntime();
  return { rt, emitted: sent };
}

function vote(rt: TableRuntime, userId: string, wants = true) {
  return applyOrForward(rt, {
    kind: "endMatchVote",
    roomId: ROOM,
    userId,
    wants,
  });
}

describe("the end-match vote, offered only after a vacancy, decided by unanimity (#850 clause 8)", () => {
  test("no vacancy yet: the vote is refused outright", async () => {
    const { rt } = stubIo();
    const game = baseGame({
      gameState: {
        players: [player("p0", "Alice"), player("p1", "Bob")],
        currentTurnIndex: 0,
        lastPlayedCombination: null,
        lastPlayedBy: -1,
        passCount: 0,
        gameMode: "free_for_all",
        roundOver: false,
        finishingOrder: [],
        openingCard: null,
        playedRanks: aThreePlayed(),
        lastMove: { seq: 0, kind: "deal" },
      },
      playerMap: { 0: "alice", 1: "bob" },
    });
    activeGames.set(ROOM, game);

    try {
      const outcome = await vote(rt, "alice");
      assert.deepEqual(outcome, { ok: false, code: "NO_VACANCY_TO_END" });
    } finally {
      activeGames.delete(ROOM);
    }
  });

  test("a seatless caller cannot vote", async () => {
    const { rt } = stubIo();
    const game = baseGame({
      gameState: midRoundOneVacated(),
      playerMap: { 0: "alice", 2: "carl", 3: "dee" },
      vacatedSeats: new Map([[1, { userId: "drita", username: "Drita", away: { rounds: 0, moves: 0 } }]]),
    });
    activeGames.set(ROOM, game);

    try {
      const outcome = await vote(rt, "ghost");
      assert.deepEqual(outcome, { ok: false, code: "NOT_SEATED" });
    } finally {
      activeGames.delete(ROOM);
    }
  });

  test("counts against the three seated humans, not the four seats at the table", async () => {
    const { rt, emitted } = stubIo();
    const game = baseGame({
      gameState: midRoundOneVacated(),
      playerMap: { 0: "alice", 2: "carl", 3: "dee" },
      vacatedSeats: new Map([[1, { userId: "drita", username: "Drita", away: { rounds: 0, moves: 0 } }]]),
    });
    activeGames.set(ROOM, game);

    try {
      await vote(rt, "alice");
      await vote(rt, "carl");
      // Two of three: not unanimous yet, and the vacated seat contributes
      // nothing to either side of the count.
      assert.equal(game.matchOver, false);
      assert.ok(!emitted.some((e) => e.event === "game:round_over"));

      await vote(rt, "dee");
      // The third and last seated human closes it — 3 of 3, not 3 of 4.
      assert.equal(game.matchOver, true);

      const over = emitted.find((e) => e.event === "game:round_over")?.payload as
        | RoundOverPayload
        | undefined;
      assert.ok(over, "unanimity ends the match");
      assert.equal(over!.voided, false, "an agreed end is not the same as an abandoned one");
      assert.deepEqual(over!.finishingOrder, []);
      assert.equal(over!.recorded, false);

      assert.ok(
        emitted.some(
          (e) =>
            e.event === "game:notification" &&
            (e.payload as { code: string }).code === "MATCH_ENDED_BY_AGREEMENT"
        ),
        "the table is told the match ended by agreement"
      );
    } finally {
      clearRoomTimers(ROOM);
      activeGames.delete(ROOM);
    }
  });

  test("every vote, a withdrawal included, tells the room who wants to end it out of the seated humans", async () => {
    const { rt, emitted } = stubIo();
    const game = baseGame({
      gameState: midRoundOneVacated(),
      playerMap: { 0: "alice", 2: "carl", 3: "dee" },
      vacatedSeats: new Map([[1, { userId: "drita", username: "Drita", away: { rounds: 0, moves: 0 } }]]),
    });
    activeGames.set(ROOM, game);

    try {
      await vote(rt, "alice");
      await vote(rt, "carl");
      await vote(rt, "alice", false);
      const states = emitted.filter((e) => e.event === "game:end_match_vote_state");
      assert.deepEqual(
        states.map((e) => [e.to, e.payload]),
        [
          [{ room: ROOM }, { votes: ["alice"], total: 3 }],
          [{ room: ROOM }, { votes: ["alice", "carl"], total: 3 }],
          [{ room: ROOM }, { votes: ["carl"], total: 3 }],
        ]
      );
    } finally {
      activeGames.delete(ROOM);
    }
  });

  test("a second player leaving empties the tally, and the room hears it", async (t) => {
    useMemoryTableStores(t);
    const { rt, emitted } = stubIo();
    const game = baseGame({
      gameState: midRoundOneVacated(),
      playerMap: { 0: "alice", 2: "carl", 3: "dee" },
      vacatedSeats: new Map([[1, { userId: "drita", username: "Drita", away: { rounds: 0, moves: 0 } }]]),
    });
    activeGames.set(ROOM, game);

    try {
      await vote(rt, "alice");
      await vacateSeat(rt, ROOM, "dee");
      const told = emitted.filter((e) => e.event === "game:end_match_vote_state").at(-1);
      assert.deepEqual([told?.to, told?.payload], [{ room: ROOM }, { votes: [], total: 2 }]);
    } finally {
      clearRoomTimers(ROOM);
      activeGames.delete(ROOM);
    }
  });

  test("the agreement is announced to the room as an info notice", async () => {
    const { rt, emitted } = stubIo();
    const game = baseGame({
      gameState: midRoundOneVacated(),
      playerMap: { 0: "alice", 2: "carl" },
      vacatedSeats: new Map([[1, { userId: "drita", username: "Drita", away: { rounds: 0, moves: 0 } }]]),
    });
    activeGames.set(ROOM, game);

    try {
      await vote(rt, "alice");
      await vote(rt, "carl");
      const notice = emitted.find(
        (e) => e.event === "game:notification" && (e.payload as { code: string }).code === "MATCH_ENDED_BY_AGREEMENT"
      );
      assert.deepEqual(notice?.to, { room: ROOM });
      assert.equal((notice?.payload as { type: string }).type, "info");
    } finally {
      clearRoomTimers(ROOM);
      activeGames.delete(ROOM);
    }
  });

  test("a repeat vote from the same seat does not double-count toward unanimity", async () => {
    const { rt, emitted } = stubIo();
    const game = baseGame({
      gameState: midRoundOneVacated(),
      playerMap: { 0: "alice", 2: "carl", 3: "dee" },
      vacatedSeats: new Map([[1, { userId: "drita", username: "Drita", away: { rounds: 0, moves: 0 } }]]),
    });
    activeGames.set(ROOM, game);

    try {
      await vote(rt, "alice");
      await vote(rt, "alice");
      await vote(rt, "alice");
      assert.equal(game.matchOver, false);
      assert.ok(!emitted.some((e) => e.event === "game:round_over"));
    } finally {
      activeGames.delete(ROOM);
    }
  });

  test("withdrawing a vote leaves the tally empty and cannot end the match", async () => {
    const { rt, emitted } = stubIo();
    const game = baseGame({
      gameState: midRoundOneVacated(),
      playerMap: { 0: "alice", 2: "carl", 3: "dee" },
      vacatedSeats: new Map([[1, { userId: "drita", username: "Drita", away: { rounds: 0, moves: 0 } }]]),
    });
    activeGames.set(ROOM, game);

    try {
      await vote(rt, "alice");
      await vote(rt, "alice", false);
      assert.equal(game.endMatchVotes.size, 0);
      assert.equal(game.matchOver, false);
      assert.ok(!emitted.some((e) => e.event === "game:round_over"));
    } finally {
      activeGames.delete(ROOM);
    }
  });

  test("withdrawing a vote from a seat that never voted is a no-op", async () => {
    const { rt } = stubIo();
    const game = baseGame({
      gameState: midRoundOneVacated(),
      playerMap: { 0: "alice", 2: "carl", 3: "dee" },
      vacatedSeats: new Map([[1, { userId: "drita", username: "Drita", away: { rounds: 0, moves: 0 } }]]),
    });
    activeGames.set(ROOM, game);

    try {
      const outcome = await vote(rt, "alice", false);
      assert.equal(outcome.ok, true);
      assert.equal(game.endMatchVotes.size, 0);
    } finally {
      activeGames.delete(ROOM);
    }
  });
});

describe("a carried vote takes everyone to the board", () => {
  const drita = { userId: "drita", username: "Drita", away: { rounds: 1, moves: null } };
  const standing = () =>
    baseGame({
      gameState: midRoundOneVacated(),
      playerMap: { 0: "alice", 2: "carl", 3: "dee" },
      vacatedSeats: new Map([[1, drita]]),
      cumulativeScores: { alice: 5, drita: 2, "bot:1": 1, carl: 3 },
      spectators: new Set(["watcher"]),
    });
  const agree = async (rt: TableRuntime) => {
    for (const userId of ["alice", "carl", "dee"]) await vote(rt, userId);
  };
  const totals = (over: RoundOverPayload) => over.scores.map((s) => [s.engineId, s.points, s.total, s.vacated]);
  const STANDINGS = [
    ["p0", 0, 5, false],
    ["p1", 0, 3, true],
    ["p2", 0, 3, false],
    ["p3", 0, 0, false],
  ];

  test("each player and spectator is served the finished table before the standings", async () => {
    const { rt, emitted } = stubIo();
    activeGames.set(ROOM, standing());
    try {
      await agree(rt);
      const over = emitted.findIndex((e) => e.event === "game:round_over");
      const states = emitted.slice(0, over).filter((e) => e.event === "game:state");
      assert.deepEqual(
        states.map((e) => [(e.to as { user: string }).user, (e.args[0] as { roundOver: boolean }).roundOver]),
        [["alice", true], ["carl", true], ["dee", true], ["watcher", true]]
      );
      assert.deepEqual(totals(emitted[over].args[0] as RoundOverPayload), STANDINGS);
    } finally {
      clearRoomTimers(ROOM);
      activeGames.delete(ROOM);
    }
  });

  test("an exchange still open is closed with the round", async () => {
    const { rt, emitted } = stubIo();
    const game = standing();
    game.gameState = {
      ...game.gameState,
      exchangePhase: { kind: "open", winnerIdx: 0, loserIdx: 2, cardFromLoser: { id: "A_spades", rank: "A", suit: "spades", isJoker: false } },
    };
    activeGames.set(ROOM, game);
    try {
      await agree(rt);
      const states = emitted.filter((e) => e.event === "game:state").map((e) => e.args[0] as GameState);
      assert.equal(states.length, 4);
      for (const state of states) assert.equal(state.exchangePhase, undefined);
    } finally {
      clearRoomTimers(ROOM);
      activeGames.delete(ROOM);
    }
  });

  test("a player back after a restart is sent the same standings", async (t) => {
    const { rt, sent } = recordingRuntime({ persist: "real" });
    const { rows } = useMemoryTableStores(t);
    await heldRoom(t, ROOM);
    activeGames.set(ROOM, standing());
    try {
      await agree(rt);
      const told = sent.find((e) => e.event === "game:round_over")?.args[0];
      await eventually(() => {
        const row = unpackPersistedState(rows.get(ROOM));
        return row.ok && row.match.endedByVote;
      }, "the vote's end persisted");
      activeGames.delete(ROOM);
      assert.equal(await rehydrateGame(rt, ROOM, "alice"), "restored");

      sent.length = 0;
      await announceRejoin(rt, "alice", ROOM, activeGames.get(ROOM)!);
      const again = sent.find((e) => e.event === "game:round_over");
      assert.deepEqual(again?.to, { user: "alice" });
      assert.deepEqual(again?.args[0], told);
    } finally {
      clearRoomTimers(ROOM);
      activeGames.delete(ROOM);
    }
  });
});

describe("a match ended by the vote is never rematched (docs/GAME-RULES.md § Decisions)", () => {
  function partlyRanked(): GameState {
    const state = midRoundOneVacated();
    // Two of the four seats finished before the table agreed to stop.
    return { ...state, finishingOrder: ["p0", "p2"] };
  }

  async function endByVote(game: OnlineGameState, rt: TableRuntime) {
    activeGames.set(ROOM, game);
    await vote(rt, "alice");
    await vote(rt, "carl");
    await vote(rt, "dee");
  }

  const vacated = new Map([[1, { userId: "drita", username: "Drita", away: { rounds: 0, moves: 0 } }]]);

  test("the rematch vote is refused, so no deal reads the partial finishingOrder", async () => {
    const { rt } = stubIo();
    const game = baseGame({
      gameState: partlyRanked(),
      playerMap: { 0: "alice", 2: "carl", 3: "dee" },
      vacatedSeats: vacated,
    });

    try {
      await endByVote(game, rt);
      assert.equal(game.endedByVote, true);

      const outcome = await applyOrForward(rt, {
        kind: "rematchVote",
        roomId: ROOM,
        userId: "alice",
        wants: true,
      });
      assert.deepEqual(outcome, refuse("REMATCH_DECLINED"));
      assert.equal(game.gameState.exchangePhase, undefined, "nothing was dealt");
      assert.deepEqual(game.gameState.finishingOrder, ["p0", "p2"]);
    } finally {
      clearRoomTimers(ROOM);
      activeGames.delete(ROOM);
    }
  });

  test("its tally closes with it, and no later vote ends it again", async () => {
    const { rt, emitted } = stubIo();
    const game = baseGame({
      gameState: partlyRanked(),
      playerMap: { 0: "alice", 2: "carl", 3: "dee" },
      vacatedSeats: vacated,
    });

    try {
      await endByVote(game, rt);
      assert.equal(game.endedByVote, true);
      assert.deepEqual(game.endMatchVotes, new Set(), "the closed match's row would keep a full tally");

      const roundsOver = () => emitted.filter((e) => e.event === "game:round_over").length;
      const before = roundsOver();
      assert.deepEqual(await vote(rt, "alice"), { ok: false, code: "NO_LIVE_GAME" });
      assert.equal(roundsOver(), before, "a vote after the close ended the match a second time");
    } finally {
      clearRoomTimers(ROOM);
      activeGames.delete(ROOM);
    }
  });

  test("a restart does not reopen the rematch", async (t) => {
    const { rt } = recordingRuntime({ persist: "real" });
    const { rows } = useMemoryTableStores(t);
    await heldRoom(t, ROOM);
    const game = baseGame({
      gameState: partlyRanked(),
      playerMap: { 0: "alice", 2: "carl", 3: "dee" },
      vacatedSeats: vacated,
    });

    try {
      await endByVote(game, rt);
      await eventually(() => {
        const row = unpackPersistedState(rows.get(ROOM));
        return row.ok && row.match.endedByVote;
      }, "the vote's end persisted");
      activeGames.delete(ROOM);

      assert.equal(await rehydrateGame(rt, ROOM, "alice"), "restored");
      const outcome = await applyOrForward(rt, {
        kind: "rematchVote",
        roomId: ROOM,
        userId: "alice",
        wants: true,
      });
      assert.deepEqual(outcome, refuse("REMATCH_DECLINED"));
    } finally {
      clearRoomTimers(ROOM);
      activeGames.delete(ROOM);
    }
  });
});

describe("GameVoteSchema — an old client's absent payload must still vote yes", () => {
  test("no payload at all defaults to wants: true", () => {
    assert.deepEqual(GameVoteSchema.parse(undefined), { wants: true });
    assert.deepEqual(GameVoteSchema.parse(null), { wants: true });
    assert.deepEqual(GameVoteSchema.parse({}), { wants: true });
  });

  test("an explicit wants is respected either way", () => {
    assert.deepEqual(GameVoteSchema.parse({ wants: false }), { wants: false });
    assert.deepEqual(GameVoteSchema.parse({ wants: true }), { wants: true });
  });
});
