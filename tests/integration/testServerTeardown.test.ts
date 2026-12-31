import { before, test } from "node:test";
import assert from "node:assert/strict";
import { hasDatabase, skipMessage, startTestServer, type TestServer } from "../helpers/testServer.ts";
import { register } from "../helpers/client.ts";
import { uniqueUsername } from "../e2e/helpers/uniqueUsername.ts";

let server: TestServer | undefined;
let cookie = "";

// The boot and the registration are a loaded runner's to take: only the teardown is held to the test's limit.
before(
  async () => {
    if (!hasDatabase()) return;
    server = await startTestServer();
    ({ cookie } = await register(server, uniqueUsername("teardown_")));
  },
  { timeout: 120_000 }
);

/**
 * Ten seconds against the harness's two-minute keep-alive — outside any honest
 * teardown, well inside a wait for one.
 */
test("stop() does not wait out a response nobody read", { timeout: 10_000 }, async (t) => {
  if (!server) {
    t.skip(skipMessage());
    return;
  }

  // Asserting on a status and never reading the body is ordinary, and it leaves
  // the socket busy rather than idle.
  await fetch(`${server.url}/api/client-errors`, {
    method: "POST",
    headers: { "content-type": "application/json", cookie },
    body: JSON.stringify({ message: "" }),
  });

  const open = await new Promise<number>((resolve, reject) =>
    server!.httpServer.getConnections((err, count) => (err ? reject(err) : resolve(count)))
  );
  // Without this the test passes on any client that releases the socket by
  // itself, having proved nothing about the server that would still be waiting.
  assert.ok(open > 0, "no connection was left open, so this proves nothing about closing one");

  await server.stop();
});
