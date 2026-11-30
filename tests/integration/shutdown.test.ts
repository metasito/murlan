import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import pg from "pg";
import { hasDatabase, skipMessage, startTestServer, type TestServer } from "../helpers/testServer.ts";
import { connectAs, waitFor } from "../helpers/client.ts";
import { uniqueUsername } from "../helpers/uniqueUsername.ts";
import { shutdown } from "../../server/http/shutdown.ts";
import { DatabaseNotOpenError, pool } from "../../server/store/db.ts";

/**
 * Drives the real shutdown routine against a real booted server with a real
 * websocket attached — the only thing that proves the http server's close
 * callback actually fires while a socket is connected, and that the writes the
 * disconnect itself triggers still reach Postgres.
 *
 * This file boots one server and then shuts it down, which cannot be undone
 * inside a process, so nothing else can go in it.
 */

/** Well under the routine's own watchdog; anything near this is a hang. */
const PROMPT_MS = 5_000;

describe("graceful shutdown", { skip: hasDatabase() ? false : skipMessage() }, () => {
  let server: TestServer;
  let observer: pg.Pool;

  before(async () => {
    server = await startTestServer();
    // Created while DATABASE_URL still points at the throwaway schema, and
    // independent of the app's pool so it survives the shutdown under test.
    observer = new pg.Pool({ connectionString: process.env.DATABASE_URL });
  });

  after(async () => {
    await observer.end().catch(() => {});
    // stop() ends the app's pool, which shutdown() already ended, so it throws — but
    // its own `finally` still drops the throwaway schema and restores
    // DATABASE_URL, which is what this hook is here for. If the test body
    // failed before shutdown() ran there is nothing to double-end, so the
    // absence of that error is reported rather than asserted: a second failure
    // here would bury the real one.
    const stopErr = await server.stop().then(
      () => null,
      (err: unknown) => err
    );
    if (!/Called end on pool more than once/.test(String(stopErr))) {
      console.warn(`stop() did not fail on the already-closed pool: ${stopErr}`);
    }
  });

  test("disconnects sockets, lets their writes land, ends the pool and exits 0", { timeout: 60_000 }, async () => {

    const { socket, user } = await connectAs(server, uniqueUsername("shutdown_"));

    // A room with this one player in it. Its teardown on disconnect
    // (handleLeaveRoom_lobby) is four queries deep and only starts after
    // updateLastSeen has already resolved, so it is a write that provably had
    // not been issued when io.close() returned.
    const created = waitFor(socket, "room:state");
    socket.emit("room:create", { gameMode: "free_for_all", maxPlayers: 2 });
    const { roomId } = await created;

    const before = await observer.query<{ status: string; last_seen: Date | null }>(
      `SELECT r.status, u.last_seen FROM rooms r, users u WHERE r.id = $1 AND u.id = $2`,
      [roomId, user.id]
    );
    assert.equal(before.rows[0].status, "waiting");

    const disconnected = waitFor(socket, "disconnect", PROMPT_MS);

    const appPool = pool();
    const exitCodes: number[] = [];
    // Awaiting this is the whole check that shutdown does not wait on a
    // connection that never ends: one that did would sit here until the
    // test's own deadline.
    await shutdown("SIGTERM", {
      io: server.io,
      server: server.httpServer,
      tables: server.rt,
      exit: (code) => exitCodes.push(code),
    });
    await disconnected;
    assert.equal(appPool.ended, true, "the pool must be closed");
    assert.throws(() => pool(), DatabaseNotOpenError);
    assert.deepEqual(exitCodes, [0], "a graceful shutdown exits 0, exactly once");

    // Read after the pool is closed: whatever is in these rows now is what the
    // shutdown let through.
    const after = await observer.query<{ status: string; last_seen: Date | null }>(
      `SELECT r.status, u.last_seen FROM rooms r, users u WHERE r.id = $1 AND u.id = $2`,
      [roomId, user.id]
    );
    assert.equal(
      after.rows[0].status,
      "finished",
      "the lobby teardown the disconnect started must have reached Postgres before the pool closed"
    );
    assert.notDeepEqual(
      after.rows[0].last_seen,
      before.rows[0].last_seen,
      "updateLastSeen must have reached Postgres before the pool closed"
    );
    const players = await observer.query(
      `SELECT 1 FROM room_players WHERE room_id = $1`,
      [roomId]
    );
    assert.equal(players.rowCount, 0, "the seat must have been released");

    // A second signal must be a no-op rather than a second pool.end().
    await shutdown("SIGINT", {
      io: server.io,
      server: server.httpServer,
      tables: server.rt,
      exit: (code) => exitCodes.push(code),
    });
    assert.deepEqual(exitCodes, [0], "re-entering shutdown must do nothing");
  });
});
