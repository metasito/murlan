// Socket.IO's `cors` option only shapes headers on an HTTP polling handshake,
// and this server is websocket-only (server/socket/socket.ts) — so the allowlist has
// to be enforced by `allowRequest`, at the upgrade itself.
import { test, before, after, describe } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { openSocket, register } from "../helpers/client.ts";
import {
  startTestServer,
  hasDatabase,
  skipMessage,
  type TestServer,
} from "../helpers/testServer.ts";

describe("who may open a socket", { skip: hasDatabase() ? false : skipMessage() }, () => {
  let server: TestServer;
  let cookie: string;

  before(async () => {
    server = await startTestServer();
    ({ cookie } = await register(server, "origin_probe"));
  });

  after(async () => {
    await new Promise((resolve) => setTimeout(resolve, 600));
    await server.stop();
  });

  test("a browser on an origin nobody allowed is refused the upgrade", async () => {
    const attempt = await openSocket(server, { cookie, origin: "https://evil.example.com" });
    if (attempt.ok) attempt.socket.close();
    assert.equal(attempt.ok, false, "a foreign origin opened a socket");
  });

  test("a native client, which sends no Origin at all, still connects", async () => {
    const attempt = await openSocket(server, { cookie });
    assert.ok(attempt.ok, attempt.ok ? "" : attempt.err);
    attempt.socket.close();
  });

  test("a websocket that never signs in uses up its address's places; a player who did gives theirs back", async (t) => {
    process.env.MURLAN_MAX_UNAUTHENTICATED_SOCKETS_PER_IP = "1";
    t.after(() => delete process.env.MURLAN_MAX_UNAUTHENTICATED_SOCKETS_PER_IP);
    const idle = new WebSocket(`${server.url.replace("http", "ws")}/socket.io/?EIO=4&transport=websocket`);
    await once(idle, "open");
    const refused = await openSocket(server, { cookie });
    if (refused.ok) refused.socket.close();
    assert.equal(refused.ok, false, "an idle websocket held no place");
    idle.close();
    await once(idle, "close");

    const player = await openSocket(server, { cookie });
    assert.ok(player.ok, player.ok ? "" : player.err);
    const next = await openSocket(server, { cookie: (await register(server, "cap_probe")).cookie });
    assert.ok(next.ok, next.ok ? "" : next.err);
    player.socket.close();
    next.socket.close();
  });

  test("no client script is served beside the sockets", async () => {
    const res = await fetch(`${server.url}/socket.io/socket.io.js`);
    assert.equal(res.status, 400);
  });

  test("an allowed origin still connects", async () => {
    const attempt = await openSocket(server, { cookie, origin: server.url });
    assert.ok(attempt.ok, attempt.ok ? "" : attempt.err);
    attempt.socket.close();
  });
});
