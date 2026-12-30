import { test, before, after, describe } from "node:test";
import assert from "node:assert/strict";
import {
  startTestServer,
  hasDatabase,
  skipMessage,
  type TestServer,
} from "../helpers/testServer.ts";
import { eventually, connectAs, waitFor } from "../helpers/client.ts";
import { playRoundOut } from "../helpers/gameDriver.ts";

/**
 * SEC-03: deleting an account mid-round must not take the whole table's results
 * with it. A socket authenticates once at the handshake and is never
 * re-checked, so nothing but the eviction stops a deleted account from holding
 * its seat to the end of the round — and its stats insert has no `users` row to
 * point at, so the failure has to stay inside that one seat's transaction.
 *
 * Its own file: `/api/auth/register` is limited per process and the suites
 * that already drive a table to game over sit at that ceiling.
 */

process.env.MURLAN_AFK_TIMEOUT_MS = "300";
process.env.MURLAN_DISCONNECT_GRACE_MS = "500";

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

    test("loses its seat and its socket, and the rest of the table still gets its results", async () => {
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

        const takeover = waitFor(alice.socket, "game:seat_bot_takeover", 5_000);
        const socketClosed = waitFor(leaver.socket, "disconnect");

        let deleteStatus = 0;
        const over = playRoundOut([alice.socket, bob.socket], () => {
          void (async () => {
            const res = await fetch(`${server.url}/api/users/me`, {
              method: "DELETE",
              headers: { cookie: leaver.cookie },
            });
            deleteStatus = res.status;
          })();
        });

        const seat = await takeover;
        assert.equal(seat.userId, leaver.user.id);
        assert.equal(seat.code, "PLAYER_LEFT_BOT_TAKEOVER");
        await socketClosed;

        await over;
        assert.equal(deleteStatus, 200, "the delete itself must still answer 200");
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
            `${user.username} played the round out and must be credited with it`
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

    test("in someone else's room, is named by neither the replay nor the opponents' history of the round", async () => {
      const host = await connectAs(server, "del_owner_arta");
      const leaver = await connectAs(server, "del_guest_luan");
      const other = await connectAs(server, "del_guest_vesa");
      const table = [host, leaver, other];
      try {
        for (const { socket } of table) {
          const joined = waitFor(socket, "room:state");
          socket.emit("room:quickmatch", { gameMode: "free_for_all", maxPlayers: 3 });
          await joined;
        }
        const dealt = table.map((c) => waitFor(c.socket, "game:state"));
        host.socket.emit("room:start");
        await Promise.all(dealt);

        let deleted: Promise<Response> | undefined;
        await playRoundOut([host.socket, other.socket], () => {
          deleted = fetch(`${server.url}/api/users/me`, { method: "DELETE", headers: { cookie: leaver.cookie } });
        });
        assert.equal((await deleted)?.status, 200);

        const replay = await eventually(async () => {
          const rows = await server.query<{ seats: { userId: string | null; name: string }[] }>(
            "SELECT seats FROM round_replays WHERE seats @> $1::jsonb",
            [JSON.stringify([{ userId: host.user.id }])]
          );
          return rows[0] ?? null;
        }, "the round's replay", 10_000);
        const history = await server.query<{ opponents: string[] }>(
          "SELECT opponents FROM round_history WHERE user_id = ANY($1)",
          [[host.user.id, other.user.id]]
        );
        assert.equal(replay.seats.length, 3);
        assert.equal(history.length, 2);
        const kept = JSON.stringify([replay, history]);
        assert.ok(!kept.includes(leaver.user.id), `the deleted account's id was kept: ${kept}`);
        assert.ok(!kept.includes(leaver.user.username), `the deleted account's name was kept: ${kept}`);
      } finally {
        for (const client of table) client.socket.close();
      }
    });
  }
);
