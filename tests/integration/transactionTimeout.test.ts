// tests/integration/transactionTimeout.test.ts — Postgres bounds a whole transaction, not only
// each statement: one that outlives its pool's bound is ended by the server, its client destroyed
// and its locks dropped, and a round's results commit ended that way is retried.
import { test, before, after, describe } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import { startTestServer, hasDatabase, skipMessage, type TestServer } from "../helpers/testServer.ts";
import { eventually, register, waitForPendingCode } from "../helpers/client.ts";
import { pendingEntry } from "../helpers/recordRound.ts";
import { claimRoom, enterTable, releaseRoom } from "../../server/game/gameOwnership.ts";
import { activeGames } from "../../server/game/gameRoom.ts";
import { settleRoundResults } from "../../server/game/roundOver.ts";
import { isTransientDbError } from "../../server/game/roundResults.ts";
import { newTable } from "../../server/game/tableState.ts";
import { createClient, createPool, inTransaction } from "../../server/store/pool.ts";
import type { GameResult } from "../../lib/achievements.ts";

const seat = (userId: string, placement: number): GameResult => ({
  userId,
  placement,
  playerCount: 2,
  playedBomb: false,
  playedJoker: false,
  matchWon: false,
  opponentsFinished: 0,
});

const SHOW = `SELECT current_setting('transaction_timeout') AS bound, current_schema() AS schema,
  current_setting('password_encryption') AS passwords, current_setting('default_toast_compression') AS toast`;
type Shown = { bound: string; schema: string; passwords: string; toast: string };

function codeOf(err: unknown): unknown {
  for (let e = err; e instanceof Error; e = e.cause) if ("code" in e) return e.code;
  return undefined;
}

describe("a transaction's total bound", { skip: hasDatabase() ? false : skipMessage(), concurrency: true }, () => {
  let server: TestServer;

  before(async () => {
    server = await startTestServer();
  });
  after(async () => {
    if (server) await server.stop();
  });

  test("the app and admin pools carry one beside the URL's own options, and nothing else does", async () => {
    const shown: Record<string, string> = {};
    for (const profile of ["app", "admin", "health"] as const) {
      const pool = createPool(profile);
      try {
        const row = (await pool.query<Shown>(SHOW)).rows[0]!;
        assert.equal(row.schema, server.schema, `${profile} lost the URL's search_path`);
        shown[profile] = row.bound;
      } finally {
        await pool.end();
      }
    }
    for (const profile of ["ddl", "ownership"] as const) {
      const client = createClient(profile, () => {});
      await client.connect();
      try {
        shown[profile] = (await client.query<Shown>(SHOW)).rows[0]!.bound;
      } finally {
        await client.end();
      }
    }
    assert.deepEqual(shown, { app: "15s", admin: "35s", health: "0", ddl: "0", ownership: "0" });
  });

  test("the server hashes passwords with SCRAM and compresses stored values with lz4", async () => {
    const [row] = await server.query<Shown>(SHOW);
    assert.deepEqual([row?.passwords, row?.toast], ["scram-sha-256", "lz4"]);
  });

  test("one idling between statements past the bound is ended, and its client leaves the pool", async () => {
    const pool = createPool("app", { max: 1 });
    try {
      const failure = await inTransaction(pool, async (client) => {
        // Each wait is under idle_in_transaction_session_timeout, which would otherwise end it first.
        for (let i = 0; i < 3; i++) {
          await client.query("SELECT 1");
          await sleep(6_000);
        }
        await client.query("SELECT 1");
      }).then(
        () => null,
        (err: unknown) => err
      );
      assert.ok(failure, "the transaction outlived its bound");
      assert.equal(isTransientDbError(failure), true, `not retried: ${String(failure)}`);
      assert.equal(pool.totalCount, 0, "the ended client is still in the pool");
      assert.equal((await pool.query<{ one: number }>("SELECT 1 AS one")).rows[0]?.one, 1, "the pool's one slot was leaked");
    } finally {
      await pool.end();
    }
  });

  test("a results commit held past the bound frees the seats and is retried until it lands", async () => {
    const ids: string[] = [];
    for (const name of ["txbound_a", "txbound_b"]) ids.push((await register(server, name)).user.id);
    await Promise.all(ids.map(waitForPendingCode));
    // Four of the commit's statements each take under statement_timeout and, together, longer than
    // the transaction may. A sequence outlives the rollback, so the retry runs at full speed.
    await server.query("CREATE SEQUENCE slow_statements");
    await server.query(`CREATE FUNCTION slow_statement() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN IF nextval('slow_statements') <= 4 THEN PERFORM pg_sleep(4.2); END IF; RETURN NULL; END $$`);
    for (const table of ["user_ratings", "user_stats", "round_history", "round_replays"]) {
      await server.query(`CREATE TRIGGER slow BEFORE INSERT ON ${table} FOR EACH STATEMENT EXECUTE FUNCTION slow_statement()`);
    }

    const roomId = randomUUID();
    const game = newTable(
      { id: roomId, code: "ABCDEF", gameMode: "free_for_all", maxPlayers: 2 },
      ids.map((userId, seatIndex) => ({ seatIndex, userId, username: `p${seatIndex}`, isBot: false }))
    );
    assert.equal(await claimRoom(roomId), true);
    assert.equal((await enterTable(roomId)).held, true);
    activeGames.set(roomId, game);
    const real = server.rt.writers.applyPendingResults;
    const attempts: { failure: unknown; seatsFree: boolean }[] = [];
    server.rt.writers.applyPendingResults = async (id, g) => {
      const applied = await real(id, g);
      const free = await server.query("SELECT id FROM users WHERE id = ANY($1) FOR UPDATE SKIP LOCKED", [ids]);
      attempts.push({ failure: applied.failure, seatsFree: free.length === ids.length });
      return applied;
    };
    try {
      game.pendingResults.push(
        pendingEntry([seat(ids[0]!, 1), seat(ids[1]!, 2)], "free_for_all", new Date(), {
          seats: ids.map((userId, seatIndex) => ({ seatIndex, userId, vacatedBy: null, name: `p${seatIndex}` })),
          moves: [{ seat: 0, combo: null, handCounts: [3, 4] }],
        })
      );
      await server.rt.writers.persistFinalState(roomId, game);
      await settleRoundResults(server.rt, game);
      assert.equal(codeOf(attempts[0]?.failure), "25P04", `the held commit ended with ${String(attempts[0]?.failure)}`);
      assert.equal(attempts[0]!.seatsFree, true, "the seats' rows stayed locked");

      await eventually(() => Promise.resolve(game.pendingResults.length === 0), "the retry never landed the round", 10_000);
      const [stats] = await server.query<{ n: number }>(
        "SELECT sum(rounds_played)::int AS n FROM user_stats WHERE user_id = ANY($1)",
        [ids]
      );
      assert.equal(stats?.n, 2, "each seat's round counted once");
    } finally {
      server.rt.writers.applyPendingResults = real;
      activeGames.delete(roomId);
      await releaseRoom(roomId);
    }
  });
});
