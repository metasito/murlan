// tests/integration/friendsWatch.test.ts — whose match the friends list offers to watch, and what the
// table's players are told of who watches.
import { test, before, after, describe } from "node:test";
import assert from "node:assert/strict";
import { startTestServer, hasDatabase, skipMessage, type TestServer } from "../helpers/testServer.ts";
import { eventually, intent, leaveRooms, waitForWhere } from "../helpers/client.ts";
import { makeClients, setUpRoom, startGame } from "../helpers/table.ts";
import { befriend } from "../helpers/friends.ts";
import { hasActiveGame } from "../helpers/liveGame.ts";

describe("watching a friend's match", { skip: hasDatabase() ? false : skipMessage() }, () => {
  let server: TestServer;
  before(async () => {
    server = await startTestServer();
  });
  after(() => server.stop());

  test("a friend's running match is offered while they allow it, nobody seated is blocked and it runs; its players see the count", async () => {
    const [friend, other, viewer] = await makeClients(server, ["fw_friend", "fw_other", "fw_viewer"]);
    await befriend(server, friend!, viewer!);
    const send = async (who: { cookie: string }, method: string, path: string, body?: object) => {
      const res = await fetch(`${server.url}${path}`, { method, headers: { cookie: who.cookie, "content-type": "application/json" }, body: body && JSON.stringify(body) });
      assert.equal(res.status, 200, await res.clone().text());
      return res.json();
    };
    const offered = async (who = viewer!) => ((await send(who, "GET", "/api/friends")) as { watchCode?: string }[])[0]!.watchCode;

    const { roomId, code } = await setUpRoom([friend!, other!], 2);
    assert.equal(await offered(), undefined, "a room that has not started");
    await startGame([friend!, other!]);
    await eventually(async () => (await offered()) === code, "the running match is offered");
    assert.equal(await offered(friend!), undefined, "the viewer is in no match");

    const allow = (allowed: boolean) => send(friend!, "POST", "/api/users/me/friends-may-watch", { allowed });
    assert.equal(((await allow(false)) as { friendsMayWatch: boolean }).friendsMayWatch, false);
    assert.equal(await offered(), undefined, "a friend who refuses");
    await allow(true);

    await send(other!, "POST", `/api/blocks/${viewer!.user.id}`);
    assert.equal(await offered(), undefined, "somebody else at the table blocked the viewer");
    await send(other!, "DELETE", `/api/blocks/${viewer!.user.id}`);
    assert.equal(await offered(), code);

    const seen = [friend!, other!].map(({ socket }) => waitForWhere(socket, "game:state", (state) => state.watchers === 1));
    assert.deepEqual(await intent(viewer!.socket, "room:spectate", { code }), { ok: true });
    await Promise.all(seen);
    const gone = waitForWhere(friend!.socket, "game:state", (state) => state.watchers === undefined);
    viewer!.socket.disconnect();
    await gone;

    await leaveRooms([friend!.socket, other!.socket]);
    await eventually(() => !hasActiveGame(roomId), "the match ended");
    assert.equal(await offered(), undefined, "a match that is over");
  });
});
