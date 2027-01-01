// tests/integration/roundResults.test.ts — a finished round's results land once (ADR 0014,
// decision 1): one transaction, cleared from the table's row by a fenced update, applied by
// whoever owns the table next when the process that finished it died first.
import { test, before, after, describe } from "node:test";
import assert from "node:assert/strict";
import pg from "pg";
import { startTestServer, hasDatabase, skipMessage, type TestServer } from "../helpers/testServer.ts";
import { eventually, register, waitFor, waitForPendingCode, waitForWhere } from "../helpers/client.ts";
import { makeClients, setUpRoom } from "../helpers/table.ts";
import { driveRound } from "../helpers/gameDriver.ts";
import { pendingEntry, pendingRow, recordRound } from "../helpers/recordRound.ts";
import { holdRowLock } from "../helpers/userLock.ts";
import { commitRoundResults } from "../../server/game/roundResults.ts";
import { claimRoom, enterTable, ownsRoom, releaseRoom } from "../../server/game/gameOwnership.ts";
import { activeGames, type OnlineGameState } from "../../server/game/gameRoom.ts";
import { clearRoomTimers } from "../../server/game/gameTimers.ts";
import { resumeOrphanedTables } from "../../server/game/tableLifecycle.ts";
import { installClock, realClock } from "../../server/http/clock.ts";
import { activeGameStore } from "../../server/store/activeGameStore.ts";
import { newTable } from "../../server/game/tableState.ts";
import { transaction } from "../../server/store/db.ts";
import { roomStore } from "../../server/store/roomStore.ts";
import type { PendingResult } from "../../shared/persistedEnvelope.ts";
import type { GameResult } from "../../lib/achievements.ts";
import type { RoundOverWriters } from "../../server/game/roundOver.ts";
import { randomUUID } from "node:crypto";

process.env.MURLAN_AFK_TIMEOUT_MS = "300";
process.env.MURLAN_DISCONNECT_GRACE_MS = "500";

const seat = (userId: string, placement: number, playerCount = 2): GameResult => ({
  userId,
  placement,
  playerCount,
  playedBomb: false,
  playedJoker: false,
  matchWon: false,
  opponentsFinished: 0,
});

const A_MOVE = { seat: 0, combo: null, handCounts: [3, 4] };

describe("a finished round's results", { skip: hasDatabase() ? false : skipMessage() }, () => {
  let server: TestServer;

  before(async () => {
    server = await startTestServer();
  });

  after(async () => {
    await server.stop();
  });

  /** The results commit locking both seats (`lockUsers`); a writer locking one seat, as the code mint does, is not it. */
  const THE_COMMITS_LOCK = /"id" in \(\$1, \$2\) ORDER BY id FOR NO KEY UPDATE/;

  /**
   * Takes the seats' row locks once registration's background code mint has landed: the mint
   * takes the same lock (`server/http/authTokens.ts`), and one still in flight would queue
   * behind it and read as the commit waiting.
   */
  async function lockSeats(ids: string[]) {
    await Promise.all(ids.map(waitForPendingCode));
    return holdRowLock("SELECT id FROM users WHERE id = ANY($1) FOR NO KEY UPDATE", [ids]);
  }

  async function users(n: number, tag: string): Promise<string[]> {
    const ids: string[] = [];
    for (let i = 0; i < n; i++) ids.push((await register(server, `${tag}_${i}`)).user.id);
    return ids;
  }

  async function recorded(ids: string[]) {
    const [stats, history, ratings, replays] = await Promise.all([
      server.query<{ n: number }>("SELECT coalesce(sum(rounds_played), 0)::int AS n FROM user_stats WHERE user_id = ANY($1)", [ids]),
      server.query<{ n: number }>("SELECT count(*)::int AS n FROM round_history WHERE user_id = ANY($1)", [ids]),
      server.query<{ n: number }>("SELECT coalesce(sum(rounds), 0)::int AS n FROM user_ratings WHERE user_id = ANY($1)", [ids]),
      server.query<{ n: number }>("SELECT count(*)::int AS n FROM round_replays WHERE jsonb_path_query_array(seats, '$[*].userId') ?| $1", [ids]),
    ]);
    return { stats: stats[0]!.n, history: history[0]!.n, ratings: ratings[0]!.n, replays: replays[0]!.n };
  }

  /** A table this process owns, holding `entry` pending in its row: claimed, entered, as the table writers expect. */
  async function ownedTable(entry: ReturnType<typeof pendingEntry>): Promise<OnlineGameState> {
    const roomId = randomUUID();
    await pendingRow(roomId, [entry]);
    assert.equal(await claimRoom(roomId), true);
    assert.equal((await enterTable(roomId)).held, true);
    return {
      roomId,
      gameState: { roundOver: false },
      pendingResults: [entry],
      landedResults: new Set([entry.round]),
    } as unknown as OnlineGameState;
  }

  test("applying the same round twice, the second after a commit whose answer was lost, lands it once", async () => {
    const ids = await users(2, "once");
    const entry = pendingEntry([seat(ids[0]!, 1), seat(ids[1]!, 2)], "free_for_all", new Date(), {
      seats: ids.map((userId, seatIndex) => ({ seatIndex, userId, vacatedBy: null, name: `p${seatIndex}` })),
      moves: [A_MOVE],
    });
    const game = await ownedTable(entry);
    try {
      const first = await server.rt.writers.applyPendingResults(game.roomId, game);
      assert.equal(first.failure, undefined);
      assert.notEqual(first.applied[0]?.ratings, null, "the first application commits");
      const unlocked = first.applied[0]?.unlocked;
      const sorted = (won: typeof unlocked) => Object.fromEntries(Object.entries(won ?? {}).map(([id, those]) => [id, [...those].sort()]));
      assert.deepEqual(sorted(unlocked), {
        [ids[0]!]: ["duelist", "first_win", "minimalist", "purist"],
        [ids[1]!]: ["runner_up"],
      });
      assert.deepEqual(await recorded(ids), { stats: 2, history: 2, ratings: 2, replays: 1 });

      // The commit landed, and this process never heard: the round is still pending in memory.
      game.pendingResults.push(entry);
      game.landedResults.add(entry.round);
      const second = await server.rt.writers.applyPendingResults(game.roomId, game);
      assert.equal(second.failure, undefined);
      const [found] = second.applied;
      assert.deepEqual([second.applied.length, found?.entry, found?.ratings], [1, entry, null], "found already applied");
      assert.deepEqual(sorted(found?.unlocked), sorted(unlocked), "what it unlocked was lost with the commit's answer");
      assert.deepEqual(game.pendingResults, []);
      assert.deepEqual(await recorded(ids), { stats: 2, history: 2, ratings: 2, replays: 1 }, "nothing applied twice");
      assert.equal(ownsRoom(game.roomId), true, "an applied round is not a lost table");

      const next = await recordRound([seat(ids[0]!, 1), seat(ids[1]!, 2)], "free_for_all", new Date(entry.finishedAt + 1));
      assert.deepEqual(next.kind === "committed" && next.unlocked, {}, "an achievement is unlocked once");
    } finally {
      await releaseRoom(game.roomId);
    }
  });

  /** A whole table for two of `ids`, claimed and entered with no row yet, as `startMatch` leaves one. */
  async function liveTable(ids: string[]): Promise<OnlineGameState> {
    const roomId = randomUUID();
    const game = newTable(
      { id: roomId, code: "ABCDEF", gameMode: "free_for_all", maxPlayers: 2 },
      ids.map((userId, seatIndex) => ({ seatIndex, userId, username: `p${seatIndex}`, isBot: false }))
    );
    assert.equal(await claimRoom(roomId), true);
    assert.equal((await enterTable(roomId)).held, true);
    return game;
  }

  const roundOf = (ids: string[], finishedAt: number): PendingResult =>
    pendingEntry([seat(ids[0]!, 1), seat(ids[1]!, 2)], "free_for_all", new Date(finishedAt), {
      seats: ids.map((userId, seatIndex) => ({ seatIndex, userId, vacatedBy: null, name: `p${seatIndex}` })),
      moves: [A_MOVE],
    });

  const rowRounds = async (roomId: string) =>
    (
      await server.query<{ rounds: number[] | null }>(
        "SELECT (SELECT array_agg((e->>'round')::bigint) FROM jsonb_array_elements(game_state->'pendingResults') e) AS rounds FROM active_games WHERE room_id = $1",
        [roomId]
      )
    )[0]?.rounds?.map(Number) ?? [];

  test("a snapshot taken after a commit whose answer was lost does not hand the retry the round again", async () => {
    const ids = await users(2, "lostsnap");
    const game = await liveTable(ids);
    activeGames.set(game.roomId, game);
    try {
      const entry = roundOf(ids, Date.now());
      game.pendingResults.push(entry);
      await server.rt.writers.persistFinalState(game.roomId, game);
      await server.rt.writers.applyPendingResults(game.roomId, game);
      assert.deepEqual(await recorded(ids), { stats: 2, history: 2, ratings: 2, replays: 1 });

      // The commit landed and its answer did not: memory still holds the round, and the table plays on.
      game.pendingResults.push(entry);
      game.landedResults.add(entry.round);
      await server.rt.writers.persistGameState(game.roomId, game);
      assert.deepEqual(await rowRounds(game.roomId), [], "a snapshot wrote memory's pending rounds into the row");

      const retry = await server.rt.writers.applyPendingResults(game.roomId, game);
      assert.deepEqual(retry.applied.map((a) => [a.entry, a.ratings]), [[entry, null]]);
      assert.deepEqual(await recorded(ids), { stats: 2, history: 2, ratings: 2, replays: 1 }, "the retry applied the round again");
    } finally {
      activeGames.delete(game.roomId);
      await releaseRoom(game.roomId);
    }
  });

  /** A round committed, its answer lost, `between` run, and then the retry: the round lands once. */
  async function lostThenRetried(tag: string, between: (game: OnlineGameState) => Promise<void>) {
    const ids = await users(2, tag);
    const game = await liveTable(ids);
    activeGames.set(game.roomId, game);
    try {
      const entry = roundOf(ids, Date.now());
      game.pendingResults.push(entry);
      await server.rt.writers.persistFinalState(game.roomId, game);
      await server.rt.writers.applyPendingResults(game.roomId, game);
      game.pendingResults.push(entry);
      game.landedResults.add(entry.round);
      await between(game);
      const retry = await server.rt.writers.applyPendingResults(game.roomId, game);
      assert.equal(retry.failure, undefined);
      assert.deepEqual(retry.applied.map((a) => [a.entry, a.ratings]), [[entry, null]], "found already applied");
      assert.deepEqual(await recorded(ids), { stats: 2, history: 2, ratings: 2, replays: 1 }, "the retry applied the round again");
    } finally {
      activeGames.delete(game.roomId);
      await releaseRoom(game.roomId);
    }
  }

  test("a lost commit answer, then the settled row purged with its room, then the retry: the round lands once", async () => {
    await lostThenRetried("purgedretry", async (game) => {
      await transaction((tx) => roomStore.purgeRooms(tx, [game.roomId]));
    });
  });

  test("a lost commit answer, then the row purged and a snapshot writing it anew, then the retry: the round lands once", async () => {
    await lostThenRetried("purgedsnap", async (game) => {
      await transaction((tx) => roomStore.purgeRooms(tx, [game.roomId]));
      await server.rt.writers.persistGameState(game.roomId, game);
      assert.deepEqual(await rowRounds(game.roomId), [], "a fresh row was written with memory's pending rounds");
    });
  });

  test("the next round's final write, queued while the last round's commit runs, never writes the committed one back", async () => {
    const ids = await users(2, "queuedfinal");
    const game = await liveTable(ids);
    const lock = await lockSeats(ids);
    try {
      const older = roundOf(ids, Date.now());
      game.pendingResults.push(older);
      await server.rt.writers.persistFinalState(game.roomId, game);
      const committing = server.rt.writers.applyPendingResults(game.roomId, game);
      await lock.waitForBlocked(1, THE_COMMITS_LOCK);

      const newer = roundOf(ids, older.round + 1);
      game.pendingResults.push(newer);
      const finalWrite = server.rt.writers.persistFinalState(game.roomId, game);
      await lock.release();
      await committing;
      await finalWrite;

      // The commit's own pass goes on to the newer round; whichever lands it, neither is left owed.
      await server.rt.writers.applyPendingResults(game.roomId, game);
      assert.deepEqual(await rowRounds(game.roomId), [], "the committed round was written back");
      assert.deepEqual(await recorded(ids), { stats: 4, history: 4, ratings: 4, replays: 2 }, "each round once");
      assert.deepEqual(game.pendingResults, []);
    } finally {
      await lock.release();
      await releaseRoom(game.roomId);
    }
  });

  test("purging a room keeps a table row that still owes its round's results", async () => {
    const ids = await users(2, "purged");
    const roomId = randomUUID();
    const settled = randomUUID();
    await pendingRow(roomId, [roundOf(ids, Date.now())]);
    await pendingRow(settled, []);
    await transaction((tx) => roomStore.purgeRooms(tx, [roomId, settled]));
    assert.equal(await activeGameStore.epochOf(roomId) !== undefined, true, "the owed round went with the room");
    assert.equal(await activeGameStore.epochOf(settled), undefined, "a settled row goes with its room");
    await server.query("DELETE FROM active_games WHERE room_id = $1", [roomId]);
  });

  test("an account deleted mid-round is skipped, and every other seat commits with it", async () => {
    const ids = await users(3, "deleted");
    await server.query("DELETE FROM users WHERE id = $1", [ids[1]]);
    const commit = await recordRound(
      [seat(ids[0]!, 1, 3), seat(ids[1]!, 2, 3), seat(ids[2]!, 3, 3)],
      "free_for_all",
      new Date()
    );
    assert.equal(commit.kind, "committed");
    assert.deepEqual(Object.keys(commit.kind === "committed" ? commit.ratings.ratingDeltas : {}).sort(), [ids[0], ids[2]].sort());
    assert.deepEqual(await recorded([ids[0]!, ids[2]!]), { stats: 2, history: 2, ratings: 2, replays: 0 });
    assert.deepEqual(await recorded([ids[1]!]), { stats: 0, history: 0, ratings: 0, replays: 0 });
  });

  test("a deletion that commits beside the round leaves its account in neither the replay nor the history", async () => {
    const [stays, plays, left] = await users(3, "beside");
    await Promise.all([stays!, plays!, left!].map(waitForPendingCode));
    // `left` gave up the seat in an earlier round, so only the seat names them; `plays` finished this one.
    const deletion = await holdRowLock("DELETE FROM users WHERE id = ANY($1)", [[plays, left]]);
    try {
      const commit = recordRound([seat(stays!, 1, 3), seat(plays!, 2, 3)], "free_for_all", new Date(), {
        seats: [
          { seatIndex: 0, userId: stays!, vacatedBy: null, name: "Stays" },
          { seatIndex: 1, userId: plays!, vacatedBy: null, name: "Plays" },
          { seatIndex: 2, userId: null, vacatedBy: left!, name: "Left" },
        ],
        moves: [A_MOVE],
      });
      await deletion.waitForBlocked(1, /ORDER BY id FOR NO KEY UPDATE/);
      await deletion.release();
      assert.equal((await commit).kind, "committed");
    } finally {
      await deletion.release();
    }
    const [replay] = await server.query<{ seats: unknown }>("SELECT seats FROM round_replays WHERE seats @> $1::jsonb", [JSON.stringify([{ userId: stays }])]);
    assert.deepEqual(replay?.seats, [
      { seatIndex: 0, userId: stays, vacatedBy: null, name: "Stays" },
      { seatIndex: 1, userId: null, vacatedBy: null, name: "" },
      { seatIndex: 2, userId: null, vacatedBy: null, name: "" },
    ]);
    const [history] = await server.query<{ opponents: string[] }>("SELECT opponents FROM round_history WHERE user_id = $1", [stays]);
    assert.deepEqual(history?.opponents, [""]);
  });

  test("a first round starts a streak for its winner alone, and one nobody moved in leaves no replay", async () => {
    const ids = await users(2, "first");
    await recordRound([seat(ids[0]!, 1), seat(ids[1]!, 2)], "free_for_all", new Date(), {
      seats: ids.map((userId, seatIndex) => ({ seatIndex, userId, vacatedBy: null, name: `p${seatIndex}` })),
      moves: [],
    });
    const streaks = await server.query<{ user_id: string; current_streak: number; best_streak: number }>(
      "SELECT user_id, current_streak, best_streak FROM user_stats WHERE user_id = ANY($1)",
      [ids]
    );
    assert.deepEqual(
      ids.map((id) => streaks.find((s) => s.user_id === id)).map((s) => [s?.current_streak, s?.best_streak]),
      [[1, 1], [0, 0]]
    );
    assert.equal((await recorded(ids)).replays, 0);
  });

  test("a commit under an epoch the table has moved on from rolls back and applies nothing", async () => {
    const ids = await users(2, "stale");
    const roomId = randomUUID();
    const entry = pendingEntry([seat(ids[0]!, 1), seat(ids[1]!, 2)], "free_for_all", new Date(), {
      seats: ids.map((userId, seatIndex) => ({ seatIndex, userId, vacatedBy: null, name: `p${seatIndex}` })),
      moves: [A_MOVE],
    });
    const stale = await pendingRow(roomId, [entry]);
    const { epoch: current } = await activeGameStore.claim(roomId);
    try {
      assert.deepEqual(await commitRoundResults(activeGameStore, roomId, stale, entry, { markFinished: false }), { kind: "absent" });
      assert.deepEqual(await recorded(ids), { stats: 0, history: 0, ratings: 0, replays: 0 });
      const [row] = await server.query<{ n: number }>(
        "SELECT jsonb_array_length(game_state->'pendingResults')::int AS n FROM active_games WHERE room_id = $1",
        [roomId]
      );
      assert.equal(row?.n, 1, "the round stays pending for the table's owner");
    } finally {
      await server.query("DELETE FROM active_games WHERE room_id = $1 AND owner_epoch = $2", [roomId, current]);
    }
  });

  for (const [when, known] of [["known to be in the row", true], ["not yet known to be in the row", false]] as const) {
    test(`a round ${when}, at a table another claim has entered, is left to that claim`, async () => {
      const ids = await users(2, known ? "moved" : "movednew");
      const entry = roundOf(ids, Date.now());
      const game = await liveTable(ids);
      game.pendingResults.push(entry);
      await server.rt.writers.persistFinalState(game.roomId, game);
      if (!known) game.landedResults.clear();
      await activeGameStore.claim(game.roomId);
      try {
        assert.deepEqual(await server.rt.writers.applyPendingResults(game.roomId, game), { applied: [], held: false });
        assert.equal(ownsRoom(game.roomId), false, "the table was not given up");
        assert.deepEqual(game.pendingResults, [entry]);
        assert.deepEqual(await rowRounds(game.roomId), [entry.round], "the round's new owner has nothing to commit");
        assert.deepEqual(await recorded(ids), { stats: 0, history: 0, ratings: 0, replays: 0 });
      } finally {
        await releaseRoom(game.roomId);
        await server.query("DELETE FROM active_games WHERE room_id = $1", [game.roomId]);
      }
    });
  }

  const roomStatus = async (roomId: string) =>
    (await server.query<{ status: string }>("SELECT status FROM rooms WHERE id = $1", [roomId]))[0]?.status;

  test("the room is finished by the last round it owes, and not while the next is being played", async () => {
    const ids = await users(2, "finishes");
    const game = await liveTable(ids);
    await server.query("INSERT INTO rooms (id, code, host_user_id, status) VALUES ($1, $2, $3, 'in_progress')", [game.roomId, game.roomId.slice(0, 6), ids[0]]);
    try {
      const first = roundOf(ids, Date.now());
      game.pendingResults.push(first);
      game.gameState = { ...game.gameState, roundOver: false };
      await server.rt.writers.applyPendingResults(game.roomId, game);
      assert.equal(await roomStatus(game.roomId), "in_progress", "a room was finished under the round being played");

      const second = roundOf(ids, first.round + 1);
      const unwritable: PendingResult = { ...roundOf(ids, first.round + 2), gameMode: null as never };
      game.pendingResults.push(second, unwritable);
      game.gameState = { ...game.gameState, roundOver: true };
      const stopped = await server.rt.writers.applyPendingResults(game.roomId, game);
      assert.ok(stopped.failure instanceof Error);
      assert.equal(stopped.held, true, "a commit that failed was read as a lost table");
      assert.deepEqual(stopped.applied.map((a) => a.entry), [second], "the round that committed was not reported");
      assert.deepEqual(game.pendingResults, [unwritable]);
      assert.deepEqual([...game.landedResults], [unwritable.round], "a retry would write back a round whose commit answer was lost");
      assert.equal(await roomStatus(game.roomId), "in_progress", "a room was finished by a round that is not its last");

      const last = roundOf(ids, first.round + 3);
      game.pendingResults.splice(0, 1, last);
      assert.equal((await server.rt.writers.applyPendingResults(game.roomId, game)).failure, undefined);
      assert.equal(await roomStatus(game.roomId), "finished");
      assert.deepEqual(await recorded(ids), { stats: 6, history: 6, ratings: 6, replays: 3 });
    } finally {
      await releaseRoom(game.roomId);
      await server.query("DELETE FROM active_games WHERE room_id = $1", [game.roomId]);
      await server.query("DELETE FROM rooms WHERE id = $1", [game.roomId]);
    }
  });

  test("a round that ends at a month's end and commits after midnight is rated in the month it ended", async () => {
    const ids = await users(2, "season");
    const finishedAt = new Date("2031-01-31T23:59:59.500Z");
    const restore = installClock({ ...realClock, now: () => Date.parse("2031-02-01T00:00:03Z") });
    try {
      await recordRound([seat(ids[0]!, 1), seat(ids[1]!, 2)], "free_for_all", finishedAt);
    } finally {
      restore();
    }
    const rows = await server.query<{ season: string }>("SELECT DISTINCT season FROM user_ratings WHERE user_id = ANY($1)", [ids]);
    assert.deepEqual(rows, [{ season: "2031-01" }]);
  });

  test("the commit's statement count does not grow with the seats", async (t) => {
    const statementsFor = async (n: number) => {
      const ids = await users(n, `count${n}`);
      const roomId = randomUUID();
      const entry = pendingEntry(
        ids.map((id, i) => ({ ...seat(id, i + 1, n), playedJoker: true })),
        "free_for_all",
        new Date(),
        { seats: ids.map((userId, seatIndex) => ({ seatIndex, userId, vacatedBy: null, name: `p${seatIndex}` })), moves: [A_MOVE] }
      );
      const epoch = await pendingRow(roomId, [entry]);
      const query = t.mock.method(pg.Client.prototype, "query");
      try {
        assert.equal((await commitRoundResults(activeGameStore, roomId, epoch, entry, { markFinished: true })).kind, "committed");
        const text = (args: unknown[]) => String((args[0] as { text?: string })?.text ?? args[0]).trim().toLowerCase();
        // Background queries on other connections (the ownership heartbeat) land in the same window.
        const begins = query.mock.calls.filter((c) => text(c.arguments) === "begin");
        assert.equal(begins.length, 1, "one transaction in the window");
        return query.mock.calls.filter((c) => c.this === begins[0]!.this).length;
      } finally {
        query.mock.restore();
        await activeGameStore.remove(roomId, epoch);
      }
    };
    const two = await statementsFor(2);
    const four = await statementsFor(4);
    assert.equal(four, two, "every table is one multi-row statement");
    assert.ok(four <= 14, `${four} statements for four humans`);
  });

  /** Plays a 2-human round whose commit never runs, then drops the table as a crashed process would. */
  async function crashBeforeTheCommit(tag: string) {
    const clients = await makeClients(server, [`${tag}_a`, `${tag}_b`]);
    const room = await setUpRoom(clients, 2, "free_for_all", "room:quickmatch");
    const writers = server.rt.writers;
    const real = writers.applyPendingResults;
    writers.applyPendingResults = () => new Promise<never>(() => {});
    void driveRound(clients, () => clients[0]!.socket.emit("room:start", { matchLength: "single" }), { onExchange: "giveback", ms: 60_000 }).catch(() => {});
    try {
      await eventually(async () => {
        const [row] = await server.query<{ n: number }>(
          "SELECT coalesce(jsonb_array_length(game_state->'pendingResults'), 0)::int AS n FROM active_games WHERE room_id = $1",
          [room.roomId]
        );
        return (row?.n ?? 0) > 0;
      }, "the final write never carried the round", 30_000);
    } finally {
      writers.applyPendingResults = real;
    }
    activeGames.delete(room.roomId);
    clearRoomTimers(room.roomId);
    await releaseRoom(room.roomId);
    return { clients, roomId: room.roomId, ids: clients.map((c) => c.user.id), real };
  }

  async function pendingInRow(roomId: string): Promise<number> {
    const [row] = await server.query<{ n: number }>(
      "SELECT coalesce(jsonb_array_length(game_state->'pendingResults'), 0)::int AS n FROM active_games WHERE room_id = $1",
      [roomId]
    );
    return row?.n ?? 0;
  }

  test("a snapshot queued while the commit runs does not write the committed round back", async () => {
    const clients = await makeClients(server, ["snapshot_a", "snapshot_b"]);
    const room = await setUpRoom(clients, 2, "free_for_all", "room:quickmatch");
    const ids = clients.map((c) => c.user.id);
    const lock = await lockSeats(ids);
    try {
      const over = driveRound(clients, () => clients[0]!.socket.emit("room:start", { matchLength: "single" }), { onExchange: "giveback", ms: 60_000 });
      over.catch(() => {});
      await lock.waitForBlocked(1, THE_COMMITS_LOCK);
      const game = activeGames.get(room.roomId)!;
      assert.equal(game.pendingResults.length, 1, "the commit is waiting on the seats' locks");
      const snapshot = server.rt.writers.persistGameState(room.roomId, game);
      await lock.release();
      await over;
      await snapshot;
      assert.equal(await pendingInRow(room.roomId), 0, "the snapshot wrote the committed round back");
      assert.deepEqual(await recorded(ids), { stats: 2, history: 2, ratings: 2, replays: 1 });
    } finally {
      await lock.release();
      for (const c of clients) c.socket.close();
    }
  });

  test("a restart between the final write and the commit: the table commits the round before it serves anyone", async () => {
    const { clients, roomId, ids, real } = await crashBeforeTheCommit("restart");
    const writers: RoundOverWriters = server.rt.writers;
    const servedFirst: boolean[] = [];
    writers.applyPendingResults = (id, game) => {
      servedFirst.push(activeGames.has(id));
      return real(id, game);
    };
    try {
      const [bob] = clients.slice(1);
      const over = waitFor(bob!.socket, "game:round_over", 10_000);
      const state = waitForWhere(bob!.socket, "game:state", (s) => s.roundOver, 10_000);
      const unlocked = waitFor(bob!.socket, "game:achievements_unlocked", 10_000);
      bob!.socket.emit("game:rejoin", { roomId });
      await state;
      assert.deepEqual(servedFirst, [false], "committed before the table was back in memory");
      assert.equal(Object.keys((await over).ratingDeltas).length, 2, "the rejoin hears the committed ratings");
      const own = await server.query<{ id: string }>("SELECT achievement_id AS id FROM user_achievements WHERE user_id = $1", [ids[1]]);
      assert.deepEqual((await unlocked).achievementIds.toSorted(), own.map((r) => r.id).toSorted(), "and what they unlocked, theirs alone");
      assert.deepEqual(await recorded(ids), { stats: 2, history: 2, ratings: 2, replays: 1 });
      assert.equal(await pendingInRow(roomId), 0, "the round is cleared from the row");
    } finally {
      writers.applyPendingResults = real;
      for (const c of clients) c.socket.close();
    }
  });

  test("a restart between the final write and the commit: the sweep commits it with nobody online", async () => {
    const { clients, roomId, ids } = await crashBeforeTheCommit("sweep");
    for (const c of clients) c.socket.close();
    await eventually(async () => {
      const online = await server.rt.presence.onlineAmong(ids);
      return online !== null && [...online.values()].every((c) => c === false);
    }, "the players never went offline");

    // As the sweeper's interval does: a pass that finds the table mid-disconnect leaves it to the next.
    await eventually(async () => {
      await resumeOrphanedTables(server.rt);
      return (await pendingInRow(roomId)) === 0;
    }, "the sweep never committed the round", 10_000);

    assert.deepEqual(await recorded(ids), { stats: 2, history: 2, ratings: 2, replays: 1 });
    assert.equal(await pendingInRow(roomId), 0);
    assert.equal(ownsRoom(roomId), false, "the sweep hands the table back");
    assert.equal(activeGames.has(roomId), false, "and wakes nothing");
  });
});
