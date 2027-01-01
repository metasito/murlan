// tests/server/roundOver.test.ts — what server/game/roundOver.ts does *around* the round
// resolution: the pending entry, the final write, the results commit and the broadcast that
// follows it.
//
// The resolution itself is tests/server/roundEnd.test.ts's: match at target, tie
// escalation, draws, the teams pair total and the `bot:<seat>` exclusion are
// all proved against resolveRoundEnd there, and are deliberately not repeated.
import { test, describe, afterEach } from "node:test";
import assert from "node:assert/strict";
import { recordingRuntime } from "../helpers/recordingRuntime.ts";
import {
  handleRoundOver,
  voidAbandonedMatch,
  endMatchByAgreement,
  rollMatchForward,
  settleRoundResults,
  type AppliedResults,
  type RoundOverWriters,
} from "../../server/game/roundOver.ts";
import { arm, pending, clearRoomTimers, seatKey } from "../../server/game/gameTimers.ts";
import { activeGames } from "../../server/game/gameRoom.ts";
import { announceRejoin } from "../../server/socket/socketTable.ts";
import { castEndMatchVote, reclaim } from "../../server/game/seatLedger.ts";
import { createDeck, firstTargetFor } from "../../lib/game/gameEngine.ts";
import { logger } from "../../server/shared/logger.ts";
import { installClock, now } from "../../server/http/clock.ts";
import { fakeClock } from "../helpers/fakeClock.ts";
import type { OnlineGameState } from "../../server/game/gameRoom.ts";
import type { GameState } from "../../lib/game/gameEngine.ts";
import type { ReplayMove } from "../../lib/game/replay.ts";
import type { PendingResult } from "../../shared/persistedEnvelope.ts";
import { onlineTable } from "../helpers/onlineTable.ts";
import { finishedRound, seat } from "../support/game.ts";
import { turns } from "../helpers/turns.ts";

const ROOM = "room_1";

type Emitted = { room: string; event: string; payload: unknown };

/**
 * A recording runtime whose sends and writer calls share one journal, so a
 * test can assert what ran before what. A writer given an Error rejects with
 * it instead of resolving; `writers` replaces a writer outright.
 */
function stubServer(
  overrides: Partial<Record<keyof RoundOverWriters, Error>> = {},
  writers: Partial<RoundOverWriters> = {}
) {
  const failing = Object.fromEntries(
    Object.entries(overrides).map(([name, failure]) => [name, () => Promise.reject(failure)])
  ) as Partial<RoundOverWriters>;
  const { rt, journal, sent } = recordingRuntime({ writers: { ...failing, ...writers } });
  const calls = () => journal.filter((e) => e.kind === "write");
  return {
    rt,
    get order(): string[] {
      return journal.map((e) => (e.kind === "send" ? e.event : e.name));
    },
    get emitted(): Emitted[] {
      return sent.map((e) => ({ room: "room" in e.to ? e.to.room : "", event: e.event, payload: e.args[0] }));
    },
    /** What each player alone was sent. */
    get told(): [user: string, event: string, payload: unknown][] {
      return sent.flatMap((e) => ("user" in e.to ? [[e.to.user, e.event, e.args[0]]] : []));
    },
    names: () => calls().map((c) => c.name),
    of: (name: keyof RoundOverWriters) => calls().filter((c) => c.name === name),
  };
}

/** A commit that writes these ratings for every pending round, as the production writer reports it. */
const committing =
  (
    ratings: AppliedResults["applied"][number]["ratings"] = { ratingDeltas: {}, ratingsAfter: {} },
    unlocked?: AppliedResults["applied"][number]["unlocked"]
  ) =>
  async (_roomId: string, game: OnlineGameState): Promise<AppliedResults> => ({
    applied: game.pendingResults.splice(0).map((entry) => ({ entry, ratings, unlocked })),
    held: true,
  });

/** A commit that fails before anything lands. */
const failingWith =
  (failure: unknown) =>
  async (): Promise<AppliedResults> => ({ applied: [], held: true, failure });

const transient = () => new Error("Connection terminated unexpectedly");
const permanent = () => Object.assign(new Error("violates check constraint"), { code: "23514" });

/** Seats in the order they finished, each still holding as many cards as `left` says. */
const placed = (...left: [name: string, cards: number][]) =>
  left.map(([name, cards], i) => seat(i, createDeck().slice(0, cards), { name, finishPosition: i + 1 }));

const finishedState = (overrides: Partial<GameState> = {}) =>
  finishedRound(placed(["Alice", 0], ["Bob", 3]), ["p0", "p1"], overrides);

const A_MOVE: ReplayMove = { seat: 0, combo: null, handCounts: [0, 3] };

const makeGame = (overrides: Partial<OnlineGameState> = {}) =>
  onlineTable({
    roomId: ROOM,
    gameState: finishedState(),
    playerMap: { 0: "u_alice", 1: "u_bob" },
    rematchVotes: new Set(["u_alice"]),
    maxPlayers: 2,
    moveLog: [A_MOVE],
    replayOpening: { seq: 1, kind: "giveback", seat: 1 },
    ...overrides,
  });

function liveGame() {
  const game = makeGame();
  activeGames.set(ROOM, game);
  return game;
}

afterEach(() => {
  activeGames.delete(ROOM);
  clearRoomTimers(ROOM);
});

describe("handleRoundOver — the broadcast", () => {
  test("the table is told once, after the round's results commit", async () => {
    const s = stubServer();

    await handleRoundOver(s.rt, ROOM, makeGame());

    assert.deepEqual(s.order, ["persistFinalState", "applyPendingResults", "game:round_over", "game:vote_state"]);
    assert.equal(s.emitted[0].room, ROOM);
  });

  test("game:over carries the resolution the game was updated with", async () => {
    const s = stubServer();
    const game = makeGame();

    await handleRoundOver(s.rt, ROOM, game);

    const payload = s.emitted[0].payload as Record<string, unknown>;
    assert.deepEqual(payload.finishingOrder, ["p0", "p1"]);
    assert.equal(payload.matchTarget, game.matchTarget);
    assert.equal(payload.matchOver, game.matchOver);
    assert.equal(payload.matchLength, "match");
    assert.equal(payload.isDraw, false);
    assert.equal(payload.recorded, true);
    assert.equal(payload.roundsPlayed, 1, "the round just decided is counted");
    // One row per seat carries every identity: the totals used to ride
    // alongside as a name -> total map, where two seats sharing a name
    // collapsed into one entry.
    assert.deepEqual(payload.scores, [
      {
        seatIndex: 0,
        engineId: "p0",
        userId: "u_alice",
        username: "Alice",
        points: 1,
        total: game.cumulativeScores.u_alice,
        vacated: false,
      },
      {
        seatIndex: 1,
        engineId: "p1",
        userId: "u_bob",
        username: "Bob",
        points: 0,
        total: game.cumulativeScores.u_bob,
        vacated: false,
      },
    ]);
    assert.equal(game.lastRoundOverPayload, payload, "a rejoin is handed the same payload");
  });

  test("game:over carries the ratings the commit wrote", async () => {
    const ratings = {
      ratingDeltas: { u_alice: 14, u_bob: -14 },
      ratingsAfter: { u_alice: { rating: 1014, rounds: 3 }, u_bob: { rating: 986, rounds: 7 } },
    };
    const s = stubServer({}, { applyPendingResults: committing(ratings) });

    await handleRoundOver(s.rt, ROOM, makeGame());

    const payload = s.emitted[0].payload as Record<string, unknown>;
    assert.deepEqual(payload.ratingDeltas, ratings.ratingDeltas);
    assert.deepEqual(payload.ratingsAfter, ratings.ratingsAfter);
  });

  test("game:over tells each rated seat what the whole match did to its rating", async () => {
    const ratings = { ratingDeltas: { u_alice: 14 }, ratingsAfter: { u_alice: { rating: 1050, rounds: 3 } } };
    const s = stubServer({}, { applyPendingResults: committing(ratings) });

    await handleRoundOver(s.rt, ROOM, makeGame({ matchRatings: { after: 0, deltas: { u_alice: 36 } } }));

    const payload = s.emitted[0].payload as Record<string, unknown>;
    assert.deepEqual(payload.ratingsAfter, { u_alice: { rating: 1050, rounds: 3, matchDelta: 50 } });
  });

  test("a round found already committed is still told to the table, without ratings", async () => {
    const s = stubServer({}, { applyPendingResults: committing(null) });
    const game = makeGame();

    await handleRoundOver(s.rt, ROOM, game);

    assert.deepEqual(s.emitted.map((e) => e.event), ["game:round_over", "game:vote_state"]);
    assert.deepEqual((s.emitted[0].payload as Record<string, unknown>).ratingDeltas, {});
  });

  test("game:over waits for the commit, however long it takes", async () => {
    let land!: () => void;
    const landed = new Promise<void>((resolve) => (land = resolve));
    const commit = committing();
    const s = stubServer({}, { applyPendingResults: async (roomId, game) => (await landed, commit(roomId, game)) });

    const over = handleRoundOver(s.rt, ROOM, makeGame());
    await new Promise((r) => setImmediate(r));
    assert.deepEqual(s.emitted.map((e) => e.event), [], "nothing is announced ahead of the commit");

    land();
    await over;
    assert.deepEqual(s.emitted.map((e) => e.event), ["game:round_over", "game:vote_state"]);
  });

  test("a single-round game names the round winner as the match winner", async () => {
    const s = stubServer();
    const game = makeGame({ matchLength: "single" });

    await handleRoundOver(s.rt, ROOM, game);

    const payload = s.emitted[0].payload as Record<string, unknown>;
    assert.equal(payload.matchOver, true, "one round is the whole match");
    assert.deepEqual(payload.matchWinnerIds, ["p0"], "Alice emptied her hand first");
    assert.equal(payload.isDraw, false);
    assert.equal(payload.matchContinues, true, "a new match is offered with nobody asked");
    assert.equal(game.matchOver, true, "the game carries the same verdict");
  });

  test("the ready gate is emptied so the next round starts from no votes", async () => {
    const s = stubServer();
    const game = makeGame();

    await handleRoundOver(s.rt, ROOM, game);

    assert.equal(game.rematchVotes.size, 0);
  });
});

describe("handleRoundOver — the pending round", () => {
  test("the final write carries the round's entry, and the commit is handed it", async () => {
    const seen: PendingResult[][] = [];
    const s = stubServer({}, {
      persistFinalState: async (_roomId, game) => void seen.push([...game.pendingResults]),
    });
    const game = makeGame({ ladder: { friends: [["u_alice", "u_bob"]] } });
    const before = now();

    await handleRoundOver(s.rt, ROOM, game);

    assert.deepEqual(s.names(), ["persistFinalState", "applyPendingResults"]);
    const [entry] = seen[0]!;
    assert.equal(seen[0]!.length, 1);
    assert.ok(entry!.finishedAt >= before, "stamped when the round ended");
    assert.equal(entry!.round, entry!.finishedAt, "a round is named by its own end");
    assert.equal(entry!.gameMode, "free_for_all");
    assert.deepEqual(entry!.ladder, { friends: [["u_alice", "u_bob"]] });
    assert.deepEqual(
      entry!.results.map((r) => [r.userId, r.placement]),
      [
        ["u_alice", 1],
        ["u_bob", 2],
      ]
    );
    assert.deepEqual(entry!.seats, [
      { seatIndex: 0, userId: "u_alice", vacatedBy: null, name: "Alice" },
      { seatIndex: 1, userId: "u_bob", vacatedBy: null, name: "Bob" },
    ]);
    assert.deepEqual(entry!.moveLog, [A_MOVE]);
    assert.deepEqual(entry!.opening, { seq: 1, kind: "giveback", seat: 1 });
    assert.deepEqual(entry!.outcome.finishingOrder, ["p0", "p1"]);
    assert.equal("ratingDeltas" in entry!.outcome, false, "the ratings are the commit's to name");
    assert.deepEqual(game.pendingResults, [], "the commit took it");
  });

  test("a bot-majority table records nothing, and is told at once", async () => {
    const s = stubServer();
    // One human, three bots — a seat with no playerMap entry is a bot.
    const game = makeGame({
      gameState: finishedState({
        players: placed(["Alice", 0], ["Bot 1", 2], ["Bot 2", 3], ["Bot 3", 4]),
        finishingOrder: ["p0", "p1", "p2", "p3"],
      }),
      playerMap: { 0: "u_alice" },
      maxPlayers: 4,
    });

    await handleRoundOver(s.rt, ROOM, game);

    assert.deepEqual(s.order, ["game:round_over", "game:vote_state", "updateRoomStatus", "persistGameState"]);
    assert.deepEqual(game.pendingResults, []);
    assert.equal((s.emitted[0].payload as { recorded: boolean }).recorded, false);
  });

  test("a round with no move log carries none, so it writes no replay", async () => {
    for (const moveLog of [null, []]) {
      const seen: (PendingResult["moveLog"])[] = [];
      const s = stubServer({}, { persistFinalState: async (_r, game) => void seen.push(game.pendingResults[0]!.moveLog) });
      await handleRoundOver(s.rt, ROOM, makeGame({ moveLog }));
      assert.deepEqual(seen, [null]);
    }
  });

  test("rounds ending in one millisecond are still separate rounds", async (t) => {
    t.after(installClock(fakeClock()));
    t.mock.method(logger, "error", () => undefined);
    const s = stubServer({}, { applyPendingResults: failingWith(permanent()) });
    const game = makeGame();
    await handleRoundOver(s.rt, ROOM, game);
    game.gameState = finishedState();
    await handleRoundOver(s.rt, ROOM, game);
    game.gameState = finishedState();
    await handleRoundOver(s.rt, ROOM, game);
    assert.equal(new Set(game.pendingResults.map((e) => e.round)).size, 3);
  });
});

/** Lets a commit a mocked timer started run to its end. */
async function settled() {
  await turns(5);
}

describe("handleRoundOver — a commit that fails", () => {
  test("one no retry can fix is logged with its entry, and the table is still told", async (t) => {
    const error = t.mock.method(logger, "error", () => undefined);
    const s = stubServer({}, { applyPendingResults: failingWith(permanent()) });
    const game = makeGame();

    await handleRoundOver(s.rt, ROOM, game);

    const logged = error.mock.calls.find((c) => String(c.arguments[1]).includes("failed to commit"));
    assert.ok(logged, "the failure is logged");
    assert.equal((logged!.arguments[0] as { entry: PendingResult }).entry, game.pendingResults[0], "with its payload");
    assert.deepEqual(
      s.emitted.map((e) => e.event),
      ["game:round_over", "game:vote_state"],
      "the table moves on to its next deal"
    );
    const payload = s.emitted[0].payload as Record<string, unknown>;
    assert.deepEqual(payload.ratingDeltas, {});
    assert.deepEqual(payload.ratingsAfter, {});
    assert.equal(game.pendingResults.length, 1, "the round stays pending");
    assert.deepEqual(s.of("updateRoomStatus")[0]?.args, [ROOM, "finished"]);

    await settleRoundResults(s.rt, game);
    assert.equal(s.emitted.length, 2, "a later attempt that fails too tells the table nothing again");
  });

  test("a round that commits logs no failure", async (t) => {
    const error = t.mock.method(logger, "error", () => undefined);

    await handleRoundOver(stubServer().rt, ROOM, makeGame());

    assert.equal(error.mock.callCount(), 0);
  });

  test("a transient one retries at 0.5 s, doubling to 5 s, until it commits", async (t) => {
    t.mock.method(logger, "warn", () => undefined);
    t.mock.timers.enable({ apis: ["setTimeout"] });
    let failures = 7;
    const attempts: number[] = [];
    let clock = 0;
    const commit = committing({ ratingDeltas: { u_alice: 5 }, ratingsAfter: {} });
    const s = stubServer({}, {
      applyPendingResults: async (roomId, game) => {
        attempts.push(clock);
        return failures-- > 0 ? failingWith(transient())() : commit(roomId, game);
      },
    });
    const game = liveGame();
    await handleRoundOver(s.rt, ROOM, game);
    assert.deepEqual(s.emitted.map((e) => e.event), ["game:round_over", "game:vote_state"], "told at the first failure");
    while (clock < 22_500) {
      clock += 500;
      t.mock.timers.tick(500);
      await settled();
    }
    assert.deepEqual(attempts, [0, 500, 1_500, 3_500, 7_500, 12_500, 17_500, 22_500]);
    assert.deepEqual(game.pendingResults, []);
    assert.equal(s.emitted.filter((e) => e.event === "game:round_over").length, 1, "the table is told once");
    t.mock.timers.tick(5_000);
    await new Promise((r) => setImmediate(r));
    assert.equal(attempts.length, 8, "nothing is retried once it committed");

    failures = 1;
    game.gameState = finishedState();
    await handleRoundOver(s.rt, ROOM, game);
    t.mock.timers.tick(500);
    await settled();
    assert.equal(attempts.length, 10, "the next outage is retried from 0.5 s again");
    assert.deepEqual(game.pendingResults, []);
  });

  test("what a round unlocked is told once, to its own player alone, when the commit lands: on a retry too", async (t) => {
    t.mock.method(logger, "warn", () => undefined);
    t.mock.timers.enable({ apis: ["setTimeout"] });
    let failures = 1;
    const commit = committing(undefined, { u_alice: ["first_win", "purist"], u_bob: ["runner_up"] });
    const s = stubServer({}, {
      applyPendingResults: async (roomId, game) => (failures-- > 0 ? failingWith(transient())() : commit(roomId, game)),
    });
    const game = liveGame();
    await handleRoundOver(s.rt, ROOM, game);
    assert.equal(s.told.length, 0, "nothing has landed yet");
    t.mock.timers.tick(500);
    await settled();
    t.mock.timers.tick(5_000);
    await settled();
    assert.deepEqual(s.told, [
      ["u_alice", "game:achievements_unlocked", { achievementIds: ["first_win", "purist"] }],
      ["u_bob", "game:achievements_unlocked", { achievementIds: ["runner_up"] }],
    ]);
    assert.deepEqual(s.emitted.filter((e) => e.room === ROOM).map((e) => e.event), ["game:round_over", "game:vote_state"]);
    assert.doesNotMatch(JSON.stringify(s.emitted.filter((e) => e.room === ROOM)), /purist/, "the table heard whose medals they are");
    await announceRejoin(s.rt, "u_bob", ROOM, game);
    assert.deepEqual(s.told.filter(([, event]) => event === "game:achievements_unlocked").slice(2), [
      ["u_bob", "game:achievements_unlocked", { achievementIds: ["runner_up"] }],
    ], "a rejoin at the results hears its own again");
  });

  test("a table another instance has taken is told nothing more from here, and its round is not retried", async (t) => {
    t.mock.timers.enable({ apis: ["setTimeout"] });
    let attempts = 0;
    const s = stubServer({}, { applyPendingResults: async () => (attempts++, { applied: [], held: false, failure: transient() }) });
    await handleRoundOver(s.rt, ROOM, liveGame());
    t.mock.timers.tick(5_000);
    await settled();
    assert.deepEqual([attempts, s.emitted, s.of("updateRoomStatus")], [1, [], []]);
  });

  test("two rounds waiting on one outage share one retry", async (t) => {
    t.mock.method(logger, "warn", () => undefined);
    t.mock.timers.enable({ apis: ["setTimeout"] });
    let attempts = 0;
    const commit = committing();
    const s = stubServer({}, {
      applyPendingResults: async (roomId, game) => (++attempts <= 3 ? failingWith(transient())() : commit(roomId, game)),
    });
    const game = liveGame();
    await handleRoundOver(s.rt, ROOM, game);
    game.gameState = finishedState();
    await handleRoundOver(s.rt, ROOM, game);
    for (let i = 0; i < 2; i++) {
      t.mock.timers.tick(500);
      await settled();
    }
    assert.equal(attempts, 3, "the second round started a retry of its own");
    t.mock.timers.tick(500);
    await settled();
    assert.deepEqual(game.pendingResults, []);
  });

  test("a retry that comes due with nothing left to commit asks for no commit", async (t) => {
    t.mock.method(logger, "warn", () => undefined);
    t.mock.timers.enable({ apis: ["setTimeout"] });
    let attempts = 0;
    const s = stubServer({}, { applyPendingResults: async () => (attempts++, failingWith(transient())()) });
    const left: Record<string, (game: OnlineGameState) => void> = {
      "the table is gone": () => void activeGames.delete(ROOM),
      "its rounds committed meanwhile": (game) => void game.pendingResults.splice(0),
    };
    for (const [why, leave] of Object.entries(left)) {
      attempts = 0;
      const game = liveGame();
      await handleRoundOver(s.rt, ROOM, game);
      leave(game);
      t.mock.timers.tick(5_000);
      await settled();
      assert.equal(attempts, 1, why);
    }
  });

  test("the next round ending with this one pending keeps both, and commits them oldest first", async (t) => {
    t.mock.method(logger, "error", () => undefined);
    const order: number[] = [];
    let fail = true;
    const commit = committing();
    const s = stubServer({}, {
      applyPendingResults: async (roomId, game) => {
        if (fail) return failingWith(permanent())();
        order.push(...game.pendingResults.map((e) => e.round));
        return commit(roomId, game);
      },
    });
    const game = makeGame();

    await handleRoundOver(s.rt, ROOM, game);
    const first = game.pendingResults[0]!.round;
    game.gameState = finishedState();
    await handleRoundOver(s.rt, ROOM, game);
    assert.equal(game.pendingResults.length, 2, "round N+1 does not replace round N");
    assert.equal(game.pendingResults[0]!.round, first);

    fail = false;
    game.gameState = finishedState();
    await handleRoundOver(s.rt, ROOM, game);
    assert.equal(order.length, 3);
    assert.deepEqual([...order].sort((a, b) => a - b), order, "applied in the order the rounds ended");
    assert.equal(order[0], first);
  });
});

/** Arms what a live table holds: both seats' AFK clocks, the bot's turn and both seats' disconnect graces. */
function armLiveTable() {
  arm("afk", `${ROOM}:u_alice`, 600_000, () => {});
  arm("afk", `${ROOM}:u_bob`, 600_000, () => {});
  arm("bot", ROOM, 600_000, () => {});
  arm("disconnect", seatKey(ROOM, "u_alice"), 600_000, () => {});
  arm("disconnect", seatKey(ROOM, "u_bob"), 600_000, () => {});
}

function liveTimers() {
  return {
    afk: pending("afk", `${ROOM}:u_alice`) || pending("afk", `${ROOM}:u_bob`),
    bot: pending("bot", ROOM),
    disconnect: pending("disconnect", seatKey(ROOM, "u_alice")) || pending("disconnect", seatKey(ROOM, "u_bob")),
  };
}

describe("handleRoundOver — what a finished round stops and starts", () => {
  test("turn clocks and disconnect graces are cancelled, and the next-round vote gets its deadline", async () => {
    const s = stubServer();
    armLiveTable();
    await handleRoundOver(s.rt, ROOM, makeGame());

    assert.deepEqual(liveTimers(), { afk: false, bot: false, disconnect: false });
    assert.equal(pending("voteDeadline", ROOM), true, "an unfinished match waits on a vote that expires");
  });

  test("a round that ends the match offers no next-round vote and arms no deadline", async () => {
    const s = stubServer();
    await handleRoundOver(s.rt, ROOM, makeGame({ matchLength: "single" }));

    assert.deepEqual(s.emitted.map((e) => e.event), ["game:round_over"]);
    assert.equal(pending("voteDeadline", ROOM), false);
  });
});

describe("closing a match without scoring", () => {
  const standingLine = (seatIndex: number, userId: string, username: string, total: number) => ({
    seatIndex,
    engineId: `p${seatIndex}`,
    userId,
    username,
    points: 0,
    total,
    vacated: false,
  });
  const closedPayload = (voided: boolean) => ({
    finishingOrder: [],
    scores: [standingLine(0, "u_alice", "Alice", 5), standingLine(1, "u_bob", "Bob", 3)],
    matchTarget: 21,
    matchLength: "match",
    roundsPlayed: 2,
    matchOver: true,
    matchWinnerIds: [],
    matchContinues: false,
    isDraw: false,
    ratingDeltas: {},
    ratingsAfter: {},
    recorded: false,
    voided,
  });
  const midMatch = () =>
    makeGame({
      roundsPlayed: 2,
      cumulativeScores: { u_alice: 5, u_bob: 3 },
      gameState: finishedState({ roundOver: false, finishingOrder: [] }),
    });

  test("an abandoned match is voided: told to the table, scored for nobody, kept as voided", async () => {
    const s = stubServer();
    const game = midMatch();
    armLiveTable();
    await voidAbandonedMatch(s.rt, ROOM, game);

    assert.deepEqual(s.emitted.map((e) => e.event), ["game:state", "game:state", "game:round_over"]);
    assert.deepEqual(s.emitted[2].payload, closedPayload(true));
    assert.equal(game.lastRoundOverPayload, s.emitted[2].payload, "a rejoin is handed the same payload");
    assert.equal(game.matchOver, true);
    assert.equal(game.endedByVote, undefined, "a void is not an agreement");
    assert.equal(game.gameState.roundOver, true);
    assert.equal(game.roundsPlayed, 2, "the round in progress is not counted");
    assert.deepEqual(game.cumulativeScores, { u_alice: 5, u_bob: 3 });
    assert.deepEqual(liveTimers(), { afk: false, bot: false, disconnect: false });
    assert.deepEqual(s.names(), ["updateRoomStatus", "persistGameState"]);
    assert.deepEqual(s.of("updateRoomStatus")[0].args, [ROOM, "finished"]);
    assert.equal(s.of("persistGameState")[0].args[1], game);
  });

  test("a match ended by agreement says so, and nothing in progress is scored", async () => {
    const s = stubServer();
    const game = midMatch();
    castEndMatchVote(game, "u_alice", true);
    armLiveTable();
    await endMatchByAgreement(s.rt, ROOM, game);

    assert.equal(game.endMatchVotes.size, 0, "a closed match keeps no vote to close it");
    assert.deepEqual(s.emitted.at(-1)?.payload, closedPayload(false));
    assert.equal(game.endedByVote, true);
    assert.equal(game.matchOver, true);
    assert.equal(game.roundsPlayed, 2);
    assert.deepEqual(liveTimers(), { afk: false, bot: false, disconnect: false });
    assert.deepEqual(s.names(), ["updateRoomStatus", "persistGameState"]);
  });

  test("a finished round whose results land after the agreement does not reopen the match", async () => {
    let commit = () => {};
    const landing = new Promise<void>((resolve) => (commit = resolve));
    const s = stubServer({}, {
      applyPendingResults: async (roomId, game) => {
        await landing;
        return committing()(roomId, game);
      },
    });
    const game = makeGame({ roundsPlayed: 2 });
    const round = handleRoundOver(s.rt, ROOM, game);
    await endMatchByAgreement(s.rt, ROOM, game);
    commit();
    await round;

    const over = s.emitted.filter((e) => e.event === "game:round_over");
    assert.equal(over.length, 1);
    assert.equal(game.pendingResults.length, 0, "the finished round is still recorded");
    assert.equal((game.lastRoundOverPayload as { matchContinues: boolean }).matchContinues, false);
  });

  test("a failing room-status write does not stop the row being written", async (t) => {
    t.mock.method(logger, "warn", () => undefined);
    const s = stubServer({ updateRoomStatus: new Error("no rooms row") });

    await endMatchByAgreement(s.rt, ROOM, midMatch());

    assert.equal(s.of("persistGameState").length, 1);
  });
});

describe("rollMatchForward", () => {
  test("a finished match starts over from nothing at the opening target", () => {
    const game = makeGame({
      matchOver: true,
      matchTarget: 51,
      roundsPlayed: 4,
      cumulativeScores: { u_alice: 52, u_bob: 10 },
    });

    rollMatchForward(game);

    assert.equal(game.matchOver, false);
    assert.equal(game.roundsPlayed, 0);
    assert.deepEqual(game.cumulativeScores, {});
    assert.equal(game.matchTarget, firstTargetFor(2, "match"));
  });

  test("a finished short match starts over at the short opening target", () => {
    const game = makeGame({ matchOver: true, matchLength: "short", matchTarget: 9, cumulativeScores: { u_alice: 9 } });

    rollMatchForward(game);

    assert.deepEqual([game.matchLength, game.matchTarget], ["short", 4]);
  });

  test("a seat reclaimed after the match rolled over counts from the new match, never below it", () => {
    const game = makeGame({
      matchOver: true,
      roundsPlayed: 6,
      playerMap: { 0: "u_alice" },
      vacatedSeats: new Map([[1, { userId: "u_bob", username: "Bob", away: { rounds: 4, moves: null } }]]),
      cumulativeScores: { u_alice: 22, "bot:1": 5 },
    });

    rollMatchForward(game);

    assert.deepEqual(reclaim(game, "u_bob"), { seat: 1, away: null });
  });

  test("an unfinished match carries on untouched", () => {
    const game = makeGame({ matchOver: false, matchTarget: 51, roundsPlayed: 4, cumulativeScores: { u_alice: 20 } });

    rollMatchForward(game);

    assert.equal(game.matchOver, false);
    assert.equal(game.roundsPlayed, 4);
    assert.deepEqual(game.cumulativeScores, { u_alice: 20 });
    assert.equal(game.matchTarget, 51);
  });
});
