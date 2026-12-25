// The three answers L-054 found wrong, each pinned without a database: the store
// is stubbed and express-session is stood in for, so only the route's own
// decision is under test.
import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import express from "express";
import type { IncomingMessage } from "node:http";
import { served } from "../helpers/served.ts";
import { mountApi } from "../../server/http/routes/index.ts";
import { userStore } from "../../server/store/userStore.ts";
import { handshakeSession } from "../../server/socket/socket.ts";
import { AUTH_UNAVAILABLE } from "../../shared/protocol.ts";

interface FakeSession {
  userId?: string;
  destroy(cb: (err?: Error) => void): void;
}

/** What the API answers a request made under `session`. */
async function answered(t: TestContext, session: FakeSession, method: string, target: string) {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    Object.assign(req, { session, sessionID: "sid-1" });
    next();
  });
  mountApi(app);
  const { request, close } = await served(app);
  t.after(close);
  const { status, body } = await request(target, { method });
  return { status, body: JSON.parse(String(body)) as { code?: string; ok?: boolean } };
}

test("/me for an account deleted under its session answers 401 NOT_AUTHENTICATED", async (t) => {
  t.mock.method(userStore, "getUser", async () => undefined);
  const res = await answered(t, { userId: "gone", destroy: (cb) => cb() }, "GET", "/api/auth/me");
  assert.equal(res.status, 401);
  assert.equal(res.body.code, "NOT_AUTHENTICATED");
});

test("logout whose session.destroy fails answers 500, not ok", async (t) => {
  const res = await answered(t, { userId: "u1", destroy: (cb) => cb(new Error("store down")) }, "POST", "/api/auth/logout");
  assert.equal(res.status, 500);
  assert.equal(res.body.code, "INTERNAL_SERVER_ERROR");
});

test("logout whose session.destroy succeeds still answers ok", async (t) => {
  assert.deepEqual(await answered(t, { userId: "u1", destroy: (cb) => cb() }, "POST", "/api/auth/logout"), { status: 200, body: { ok: true } });
});

test("a handshake whose session store errors is refused AUTH_UNAVAILABLE, not the driver's message", () => {
  const failing: express.RequestHandler = (_req, _res, next) => next(new Error("connection terminated unexpectedly"));
  let refused: Error | undefined;
  handshakeSession(failing)({ request: {} as IncomingMessage }, (err) => {
    refused = err;
  });
  assert.equal(refused?.message, AUTH_UNAVAILABLE);
});

test("a handshake whose session loads passes through", () => {
  const loaded: express.RequestHandler = (_req, _res, next) => next();
  let called = false;
  let refused: Error | undefined;
  handshakeSession(loaded)({ request: {} as IncomingMessage }, (err) => {
    called = true;
    refused = err;
  });
  assert.ok(called);
  assert.equal(refused, undefined);
});
