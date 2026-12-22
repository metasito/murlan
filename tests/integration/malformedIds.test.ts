// An id column is a uuid, which Postgres refuses to compare with anything else (22P02): an id a
// client made up has to be refused before a query, or it is a 500.
import { test, before, after, describe } from "node:test";
import assert from "node:assert/strict";
import { startTestServer, hasDatabase, skipMessage, type TestServer } from "../helpers/testServer.ts";
import { ackUnchecked, connectAs } from "../helpers/client.ts";
import { HTTP } from "../../shared/http.ts";
import { PLAYER_REPORT_REASONS } from "../../shared/httpSchemas.ts";
import { __resetRateLimits as resetSocketLimits } from "../../server/socket/socketSafety.ts";

/** A code players type, not a row's id. */
const NOT_AN_ID = new Set(["roomCode"]);

const idRoutes = Object.keys(HTTP).filter((route) =>
  [...route.matchAll(/:(\w+)/g)].some(([, name]) => !NOT_AN_ID.has(name!))
);

describe("an id that is no uuid", { skip: hasDatabase() ? false : skipMessage() }, () => {
  let server: TestServer;
  before(async () => { server = await startTestServer(); });
  after(async () => { if (server) await server.stop(); });

  test("is refused by every route that takes an id, and so is a real one in upper case", async () => {
    assert.ok(idRoutes.length >= 8, idRoutes.join(", "));
    const { user, cookie, socket } = await connectAs(server, "malformed");
    socket.close();
    const answers: string[] = [];
    for (const id of ["not-a-uuid", "bot:1", user.id.toUpperCase()]) {
      for (const route of idRoutes) {
        const [method, path] = route.split(" ") as [string, string];
        const res = await fetch(`${server.url}${path.replace(/:\w+/, id)}`, {
          method,
          headers: { cookie, "content-type": "application/json" },
          body: method === "POST" ? JSON.stringify({ reason: PLAYER_REPORT_REASONS[0] }) : undefined,
        });
        const { code } = (await res.json()) as { code?: string };
        if (res.status !== 400 || code !== "INVALID_PARAMETER") answers.push(`${route} with ${id}: ${res.status} ${code}`);
      }
    }
    assert.deepEqual(answers, []);
  });

  test("is refused by every socket event that takes one", async () => {
    const { user, socket } = await connectAs(server, "malformedsock");
    const answers: string[] = [];
    try {
      for (const id of ["not-a-uuid", "bot:1", user.id.toUpperCase()]) {
        resetSocketLimits();
        for (const [event, payload] of [
          ["game:rejoin", { roomId: id }],
          ["room:leave", { roomId: id }],
          ["friend:invite", { friendUserId: id, roomCode: "ABCDEF" }],
        ] as const) {
          const reply = JSON.stringify(await ackUnchecked(socket, event, [payload]));
          if (reply !== JSON.stringify({ ok: false, code: "INVALID_PAYLOAD" })) answers.push(`${event} with ${id}: ${reply}`);
        }
      }
    } finally {
      socket.close();
    }
    assert.deepEqual(answers, []);
  });
});
