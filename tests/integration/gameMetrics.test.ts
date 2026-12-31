// The socket-level game metrics (#2188), counted by a real server as a client closes and rejoins.
// The server runs in this process, so its registry is the one `scraped` reads.
import { test, before, after, describe } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { startTestServer, hasDatabase, skipMessage, type TestServer } from "../helpers/testServer.ts";
import { connectAs, eventually, waitFor, type TestSocket } from "../helpers/client.ts";
import { uniqueUsername } from "../e2e/helpers/uniqueUsername.ts";
import { scraped } from "../helpers/scrape.ts";

describe("socket-level game metrics", { skip: hasDatabase() ? false : skipMessage() }, () => {
  let server: TestServer;
  const sockets: TestSocket[] = [];

  before(async () => {
    server = await startTestServer();
  });
  after(async () => {
    for (const s of sockets) if (s.connected) s.close();
    await server.stop();
  });

  async function player(tag: string) {
    const c = await connectAs(server, uniqueUsername(`gm_${tag}`));
    sockets.push(c.socket);
    return c;
  }

  test("a client closing its socket is counted under Socket.IO's reason", async () => {
    const { socket } = await player("close");
    const reason = { reason: "client namespace disconnect" };
    const before = await scraped("socket_closes_total", reason);
    socket.close();
    await eventually(async () => (await scraped("socket_closes_total", reason)) - before === 1 || null, "the close to be counted");
  });

  test("a rejoin is counted by the code the client was told: refused, then accepted", async () => {
    const a = await player("rejoin_a");
    const b = await player("rejoin_b");
    const refusedBefore = await scraped("rejoins_total", { code: "NO_LIVE_GAME" });
    const failed = waitFor(a.socket, "game:rejoin_failed");
    a.socket.emit("game:rejoin", { roomId: randomUUID() });
    await failed;
    assert.equal((await scraped("rejoins_total", { code: "NO_LIVE_GAME" })) - refusedBefore, 1);

    const made = waitFor(a.socket, "room:state");
    a.socket.emit("room:create", { gameMode: "free_for_all", maxPlayers: 2 });
    const room = await made;
    const seated = waitFor(a.socket, "room:state");
    b.socket.emit("room:join", { code: room.code });
    await seated;
    const dealt = waitFor(b.socket, "game:state", 10_000);
    a.socket.emit("room:start");
    await dealt;

    const okBefore = await scraped("rejoins_total", { code: "OK" });
    const back = waitFor(b.socket, "game:state");
    b.socket.emit("game:rejoin", { roomId: room.roomId });
    await back;
    await eventually(async () => (await scraped("rejoins_total", { code: "OK" })) - okBefore === 1 || null, "the rejoin to be counted");
  });
});
