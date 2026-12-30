import { test, before, after, describe } from "node:test";
import assert from "node:assert/strict";
import {
  startTestServer,
  hasDatabase,
  skipMessage,
  type TestServer,
} from "../helpers/testServer.ts";
import { eventually, connectAs, waitFor } from "../helpers/client.ts";

/**
 * SEC-03: deleting an account mid-round must not take the whole table's results
 * with it. A socket authenticates once at the handshake and is never
 * re-checked, so nothing but the eviction stops a deleted account from holding
 * its seat — and its stats insert has no `users` row to
 * point at, so the failure has to stay inside that one seat's transaction.
 */

describe(
  "an account deleted mid-round",
  { skip: hasDatabase() ? false : skipMessage() },
  () => {
    let server: TestServer;

    before(async () => {
      server = await startTestServer();
    });

    after(async () => {
      await server.stop();
    });

    test("loses its seat and its socket, and ends the match with its results for the rest of the table", async () => {
      // The leaver hosts: deleting an account also deletes the rooms rows it
      // owns, which is the case where the seat is hardest to release.
      const leaver = await connectAs(server, "del_host_lek");
      const alice = await connectAs(server, "del_stay_alma");
      const bob = await connectAs(server, "del_stay_bekim");
      try {
        const created = waitFor(leaver.socket, "room:state");
        leaver.socket.emit("room:quickmatch", { gameMode: "free_for_all", maxPlayers: 3 });
        await created;
        for (const guest of [alice, bob]) {
          const joined = waitFor(guest.socket, "room:state");
          guest.socket.emit("room:quickmatch", { gameMode: "free_for_all", maxPlayers: 3 });
          await joined;
        }

        const dealt = [leaver, alice, bob].map((c) => waitFor(c.socket, "game:state"));
        leaver.socket.emit("room:start");
        await Promise.all(dealt);

        const over = waitFor(alice.socket, "game:round_over");
        const socketClosed = waitFor(leaver.socket, "disconnect");
        const deleted = await fetch(`${server.url}/api/users/me`, { method: "DELETE", headers: { cookie: leaver.cookie } });
        assert.equal(deleted.status, 200, "the delete itself must still answer 200");
        await socketClosed;

        const { matchOver, matchWinnerIds, scores } = await over;
        assert.equal(matchOver, true);
        assert.deepEqual(matchWinnerIds.map((id) => [alice, bob].some((c) => scores.find((s) => s.engineId === id)?.userId === c.user.id)), [true]);
        const me = await fetch(`${server.url}/api/auth/me`, { headers: { cookie: leaver.cookie } });
        assert.equal(me.status, 401, "the deleted account's cookie must sign nobody in");

        for (const { user } of [alice, bob]) {
          const stats = await eventually(async () => {
            const res = await server.query(
              "SELECT rounds_played FROM user_stats WHERE user_id = $1",
              [user.id]
            );
            return res[0] ?? null;
          }, `the stats row for ${user.username}`, 10_000);
          assert.equal(
            Number(stats.rounds_played),
            1,
            `${user.username} stayed to the end and must be credited with it`
          );

          const history = await eventually(async () => {
            const res = await server.query(
              "SELECT placement FROM round_history WHERE user_id = $1",
              [user.id]
            );
            return res[0] ?? null;
          }, `the history row for ${user.username}`, 10_000);
          assert.ok(
            Number(history.placement) >= 1,
            `${user.username} must have a round_history row for the round`
          );

          // The ladder is one transaction for the whole table by design, so
          // the seat that cannot be rated has to be dropped before it opens.
          const rating = await eventually(async () => {
            const res = await server.query(
              "SELECT rounds FROM user_ratings WHERE user_id = $1",
              [user.id]
            );
            return res[0] ?? null;
          }, `the rating row for ${user.username}`, 10_000);
          assert.equal(Number(rating.rounds), 1, `${user.username} must move on the ladder`);
        }

        const ghost = await server.query(
          `SELECT 1 FROM user_stats WHERE user_id = $1
           UNION ALL SELECT 1 FROM round_history WHERE user_id = $1
           UNION ALL SELECT 1 FROM user_ratings WHERE user_id = $1`,
          [leaver.user.id]
        );
        assert.equal(ghost.length, 0, "a deleted account is written nowhere");
      } finally {
        for (const client of [leaver, alice, bob]) client.socket.close();
      }
    });
  }
);
