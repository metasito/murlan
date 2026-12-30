// #850 clause 8: once a seat has been vacated, any remaining player may call a
// unanimous, penalty-free vote to end the match. Reuses the rematch gate's
// own unanimity/abstention shape (`votesUnanimous`, the same formula
// `rematchAnswered` uses) rather than a second vote mechanism — the seats a
// vote counts against is `Object.keys(playerMap).length`, so a bot or a
// vacated seat (neither ever in playerMap) abstains by construction.
import { test, describe, afterEach } from "node:test";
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
import type { OnlineGameState } from "../../server/game/gameRoom.ts";
import { onlineTable, tableDritaLeft } from "../helpers/onlineTable.ts";
import type { RoundOverPayload } from "../../shared/protocol.ts";
import type { GameState } from "../../lib/game/gameEngine.ts";
import { refuse } from "../../server/shared/refusal.ts";
import { midRound, seated } from "../support/game.ts";
import { unpackPersistedState } from "../../shared/persistedEnvelope.ts";
import { eventually } from "../helpers/client.ts";

const ROOM = "end-match-vote-room";

afterEach(() => {
  clearRoomTimers(ROOM);
  activeGames.delete(ROOM);
});

const vote = (rt: TableRuntime, userId: string, wants = true) =>
  applyOrForward(rt, { kind: "endMatchVote", roomId: ROOM, userId, wants });

const rematchVote = (rt: TableRuntime, userId: string) =>
  applyOrForward(rt, { kind: "rematchVote", roomId: ROOM, userId, wants: true });

const agree = async (rt: TableRuntime) => {
  for (const userId of ["alice", "carl", "dee"]) await vote(rt, userId);
};

/** The table Drita left, in memory. */
function vacatedTable(over: Partial<OnlineGameState> = {}): OnlineGameState {
  const game = tableDritaLeft({ roomId: ROOM, roundsPlayed: 2, ...over });
  activeGames.set(ROOM, game);
  return game;
}

const endPersisted = (rows: Map<string, unknown>) =>
  eventually(() => {
    const row = unpackPersistedState(rows.get(ROOM));
    return row.ok && row.match.endedByVote;
  }, "the vote's end persisted");

describe("the end-match vote, offered only after a vacancy, decided by unanimity (#850 clause 8)", () => {
  test("no vacancy yet: the vote is refused outright", async () => {
    const { rt } = recordingRuntime();
    activeGames.set(
      ROOM,
      onlineTable({ roomId: ROOM, gameState: midRound({ players: seated("Alice", "Bob") }), playerMap: { 0: "alice", 1: "bob" } })
    );
    assert.deepEqual(await vote(rt, "alice"), { ok: false, code: "NO_VACANCY_TO_END" });
  });

  test("a seatless caller cannot vote", async () => {
    const { rt } = recordingRuntime();
    vacatedTable();
    assert.deepEqual(await vote(rt, "ghost"), { ok: false, code: "NOT_SEATED" });
  });

  test("counts against the three seated humans, not the four seats at the table", async () => {
    const { rt, sent } = recordingRuntime();
    const game = vacatedTable();

    await vote(rt, "alice");
    await vote(rt, "carl");
    // Two of three: not unanimous yet, and the vacated seat contributes
    // nothing to either side of the count.
    assert.equal(game.matchOver, false);
    assert.ok(!sent.some((e) => e.event === "game:round_over"));

    await vote(rt, "dee");
    // The third and last seated human closes it — 3 of 3, not 3 of 4.
    assert.equal(game.matchOver, true);

    const over = sent.find((e) => e.event === "game:round_over")?.payload as RoundOverPayload | undefined;
    assert.ok(over, "unanimity ends the match");
    assert.equal(over.voided, false, "an agreed end is not the same as an abandoned one");
    assert.deepEqual(over.finishingOrder, []);
    assert.equal(over.recorded, false);

    const notice = sent.find(
      (e) => e.event === "game:notification" && (e.payload as { code: string }).code === "MATCH_ENDED_BY_AGREEMENT"
    );
    assert.deepEqual(notice?.to, { room: ROOM }, "the table is told the match ended by agreement");
    assert.equal((notice?.payload as { type: string }).type, "info");
  });

  test("every vote, a withdrawal included, tells the room who wants to end it out of the seated humans", async () => {
    const { rt, sent } = recordingRuntime();
    vacatedTable();
    await vote(rt, "alice");
    await vote(rt, "carl");
    await vote(rt, "alice", false);
    assert.deepEqual(
      sent.filter((e) => e.event === "game:end_match_vote_state").map((e) => [e.to, e.payload]),
      [
        [{ room: ROOM }, { votes: ["alice"], total: 3 }],
        [{ room: ROOM }, { votes: ["alice", "carl"], total: 3 }],
        [{ room: ROOM }, { votes: ["carl"], total: 3 }],
      ]
    );
  });

  test("a second player leaving empties the tally, and the room hears it", async (t) => {
    useMemoryTableStores(t);
    const { rt, sent } = recordingRuntime();
    vacatedTable();
    await vote(rt, "alice");
    await vacateSeat(rt, ROOM, "dee");
    const told = sent.filter((e) => e.event === "game:end_match_vote_state").at(-1);
    assert.deepEqual([told?.to, told?.payload], [{ room: ROOM }, { votes: [], total: 2 }]);
  });

  test("a tally cleared by the seat's return is corrected ahead of the next state that offers the vote", async (t) => {
    useMemoryTableStores(t);
    const { rt, sent } = recordingRuntime();
    vacatedTable();
    await vote(rt, "alice");
    assert.deepEqual(await applyOrForward(rt, { kind: "rejoin", roomId: ROOM, userId: "drita", seated: false }), { ok: true });

    sent.length = 0;
    await vacateSeat(rt, ROOM, "dee");
    const events = sent.map((e) => e.event);
    const tally = events.indexOf("game:end_match_vote_state");
    assert.ok(tally !== -1 && tally < events.indexOf("game:state"), `sent ${events}`);
    assert.deepEqual([sent[tally]?.to, sent[tally]?.payload], [{ room: ROOM }, { votes: [], total: 3 }]);
  });

  test("a repeat vote from the same seat does not double-count toward unanimity", async () => {
    const { rt, sent } = recordingRuntime();
    const game = vacatedTable();
    for (let i = 0; i < 3; i++) await vote(rt, "alice");
    assert.equal(game.matchOver, false);
    assert.ok(!sent.some((e) => e.event === "game:round_over"));
  });

  test("withdrawing a vote leaves the tally empty and cannot end the match, whether or not the seat had voted", async () => {
    const { rt, sent } = recordingRuntime();
    const game = vacatedTable();
    assert.equal((await vote(rt, "alice", false)).ok, true);
    assert.equal(game.endMatchVotes.size, 0);

    await vote(rt, "alice");
    await vote(rt, "alice", false);
    assert.equal(game.endMatchVotes.size, 0);
    assert.equal(game.matchOver, false);
    assert.ok(!sent.some((e) => e.event === "game:round_over"));
  });
});

describe("a carried vote takes everyone to the board", () => {
  const standing = () =>
    vacatedTable({
      vacatedSeats: new Map([[1, { userId: "drita", username: "Drita", away: { rounds: 1, moves: null } }]]),
      cumulativeScores: { alice: 5, drita: 2, "bot:1": 1, carl: 3 },
      spectators: new Set(["watcher"]),
    });
  const totals = (over: RoundOverPayload) => over.scores.map((s) => [s.engineId, s.points, s.total, s.vacated]);
  const STANDINGS = [
    ["p0", 0, 5, false],
    ["p1", 0, 3, true],
    ["p2", 0, 3, false],
    ["p3", 0, 0, false],
  ];

  test("each player and spectator is served the finished table before the standings", async () => {
    const { rt, sent } = recordingRuntime();
    standing();
    await agree(rt);
    const over = sent.findIndex((e) => e.event === "game:round_over");
    const states = sent.slice(0, over).filter((e) => e.event === "game:state");
    assert.deepEqual(
      states.map((e) => [(e.to as { user: string }).user, (e.args[0] as { roundOver: boolean }).roundOver]),
      [["alice", true], ["carl", true], ["dee", true], ["watcher", true]]
    );
    assert.deepEqual(totals(sent[over].args[0] as RoundOverPayload), STANDINGS);
  });

  test("an exchange still open is closed with the round", async () => {
    const { rt, sent } = recordingRuntime();
    const game = standing();
    game.gameState = {
      ...game.gameState,
      exchangePhase: { kind: "open", winnerIdx: 0, loserIdx: 2, cardFromLoser: { id: "A_spades", rank: "A", suit: "spades", isJoker: false } },
    };
    await agree(rt);
    const states = sent.filter((e) => e.event === "game:state").map((e) => e.args[0] as GameState);
    assert.equal(states.length, 4);
    for (const state of states) assert.equal(state.exchangePhase, undefined);
  });

  test("a player back after a restart is sent the same standings", async (t) => {
    const { rt, sent } = recordingRuntime({ persist: "real" });
    const { rows } = useMemoryTableStores(t);
    await heldRoom(t, ROOM);
    standing();
    await agree(rt);
    const told = sent.find((e) => e.event === "game:round_over")?.args[0];
    await endPersisted(rows);
    activeGames.delete(ROOM);
    assert.equal(await rehydrateGame(rt, ROOM, "alice"), "restored");

    sent.length = 0;
    await announceRejoin(rt, "alice", ROOM, activeGames.get(ROOM)!);
    const again = sent.find((e) => e.event === "game:round_over");
    assert.deepEqual(again?.to, { user: "alice" });
    assert.deepEqual(again?.args[0], told);
  });
});

describe("a match ended by the vote is never rematched (docs/product/GAME-RULES.md § Decisions)", () => {
  /** Two of the four seats finished before the table agreed to stop. */
  function partlyRanked(): OnlineGameState {
    const game = vacatedTable();
    game.gameState = { ...game.gameState, finishingOrder: ["p0", "p2"] };
    return game;
  }

  test("the rematch vote is refused, so no deal reads the partial finishingOrder", async () => {
    const { rt } = recordingRuntime();
    const game = partlyRanked();
    await agree(rt);
    assert.equal(game.endedByVote, true);

    assert.deepEqual(await rematchVote(rt, "alice"), refuse("REMATCH_DECLINED"));
    assert.equal(game.gameState.exchangePhase, undefined, "nothing was dealt");
    assert.deepEqual(game.gameState.finishingOrder, ["p0", "p2"]);
  });

  test("its tally closes with it, and no later vote ends it again", async () => {
    const { rt, sent } = recordingRuntime();
    const game = partlyRanked();
    await agree(rt);
    assert.equal(game.endedByVote, true);
    assert.deepEqual(game.endMatchVotes, new Set(), "the closed match's row would keep a full tally");

    const roundsOver = () => sent.filter((e) => e.event === "game:round_over").length;
    const before = roundsOver();
    assert.deepEqual(await vote(rt, "alice"), { ok: false, code: "NO_LIVE_GAME" });
    assert.equal(roundsOver(), before, "a vote after the close ended the match a second time");
  });

  test("a restart does not reopen the rematch", async (t) => {
    const { rt } = recordingRuntime({ persist: "real" });
    const { rows } = useMemoryTableStores(t);
    await heldRoom(t, ROOM);
    partlyRanked();
    await agree(rt);
    await endPersisted(rows);
    activeGames.delete(ROOM);

    assert.equal(await rehydrateGame(rt, ROOM, "alice"), "restored");
    assert.deepEqual(await rematchVote(rt, "alice"), refuse("REMATCH_DECLINED"));
  });
});
