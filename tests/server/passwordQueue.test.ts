// The Argon2 queue bound at the HTTP boundary (PLAN 4.6): a saturated queue sheds with
// 429 + Retry-After before any account lookup, so the answer cannot tell a caller whether
// the account it named exists, and the shed request does no derivation. The shed also
// spends no rate-limit budget: the gate stands ahead of the limiters, and a derivation
// shed after it refunds every count it took.
import { test } from "node:test";
import assert from "node:assert/strict";
import type { Request, Response } from "express";
import express from "express";
import { register } from "@prometheus-io/client";
import { hashPassword, markPasswordHashShed, passwordHashShed, PasswordHashQueueFullError } from "../../server/http/passwordHash.ts";
import { shedWhenHashQueueFull } from "../../server/http/routes/auth.ts";
import { errorHandler } from "../../server/http/errorHandler.ts";
import { routeLimiter } from "../../server/http/rateLimit.ts";
import { allRouteCalls } from "../helpers/routeSources.ts";
import { served } from "../helpers/served.ts";
import "../../server/shared/metrics.ts";

function fakeResponse() {
  const captured: { status?: number; headers: Record<string, string>; body?: unknown } = { headers: {} };
  const res = {
    status(code: number) {
      captured.status = code;
      return res;
    },
    set(name: string, value: string) {
      captured.headers[name.toLowerCase()] = value;
      return res;
    },
    json(body: unknown) {
      captured.body = body;
      return res;
    },
    writableEnded: false,
    headersSent: false,
    locals: {} as Record<string, unknown>,
  };
  return { res: res as unknown as Response, captured };
}

test("a full queue sheds at the gate with 429, Retry-After and the standard shape", async () => {
  const saved = process.env.MURLAN_ARGON2_MAX_WAITING;
  process.env.MURLAN_ARGON2_MAX_WAITING = "0";
  try {
    const running = [hashPassword("one-password"), hashPassword("two-password")];
    let reached = false;
    const { res, captured } = fakeResponse();
    shedWhenHashQueueFull({} as Request, res, () => {
      reached = true;
    });
    assert.equal(reached, false, "the handler, and its account lookup, never ran");
    assert.equal(captured.status, 429);
    assert.equal(passwordHashShed(res), true, "the shed is marked for the limiters to refund");
    assert.ok(Number(captured.headers["retry-after"]) >= 1);
    assert.equal((captured.body as { code: string }).code, "RATE_LIMITED");
    await Promise.all(running);

    let passed = false;
    const idle = fakeResponse();
    shedWhenHashQueueFull({} as Request, idle.res, () => {
      passed = true;
    });
    assert.equal(passed, true, "an idle queue lets the request through");
    assert.equal(idle.captured.status, undefined);
    assert.equal(passwordHashShed(idle.res), false);
  } finally {
    if (saved === undefined) delete process.env.MURLAN_ARGON2_MAX_WAITING;
    else process.env.MURLAN_ARGON2_MAX_WAITING = saved;
  }
});

test("a derivation shed after the gate answers the same 429 through the error handler", () => {
  const { res, captured } = fakeResponse();
  const req = { log: { warn() {}, error() {} } } as unknown as Request;
  errorHandler(new PasswordHashQueueFullError(2), req, res, () => {});
  assert.equal(captured.status, 429);
  assert.equal(captured.headers["retry-after"], "2");
  assert.equal((captured.body as { code: string }).code, "RATE_LIMITED");
  assert.equal(passwordHashShed(res), true, "a race shed is marked for the limiters to refund");
});

test("the shed gate stands ahead of every limiter on every route that derives a password", () => {
  const deriving = [
    "POST /api/auth/register",
    "POST /api/auth/login",
    "POST /api/auth/change-password",
    "POST /api/auth/reset-password",
  ];
  const calls = new Map(allRouteCalls().map((c) => [c.route, c.middleware]));
  for (const route of deriving) {
    const middleware = calls.get(route);
    assert.ok(middleware, `${route} not found — the scan read nothing`);
    assert.equal(middleware[0], "shedWhenHashQueueFull", `${route}: a shed would spend a limiter count`);
    assert.ok(middleware.some((name) => /Limiter$/.test(name)), `${route} names no limiter`);
  }
});

/** A one-count budget whose handler answers as the query asks: shed, refused, or done. */
async function budgeted(name: string, skipSuccessfulRequests?: boolean) {
  const app = express();
  app.get(
    "/",
    routeLimiter({ name, windowMs: 60_000, defaultMax: 1, skipSuccessfulRequests, message: { code: "LIMITER_OWN_429" } }),
    (req, res) => {
      if (req.query.shed) {
        markPasswordHashShed(res);
        res.status(429).json({ code: "RATE_LIMITED" });
      } else if (req.query.fail) res.status(401).json({ code: "INVALID_CREDENTIALS" });
      else res.status(202).json({ ok: true });
    }
  );
  const { url, close } = await served(app);
  const get = async (query: string) => {
    const res = await fetch(`${url}/?${query}`);
    const body = (await res.json()) as { code?: string };
    // The refund lands on the response's finish, after the client has the body.
    await new Promise((resolve) => setTimeout(resolve, 25));
    return { status: res.status, code: body.code };
  };
  return { get, close };
}

test("a shed 429 refunds a skip-successful lockout budget; a wrong guess still spends it", async () => {
  const { get, close } = await budgeted("shedRefundLockout", true);
  try {
    assert.deepEqual(await get("shed=1"), { status: 429, code: "RATE_LIMITED" });
    assert.deepEqual(await get("fail=1"), { status: 401, code: "INVALID_CREDENTIALS" }, "the shed spent the lockout budget");
    assert.deepEqual(await get("fail=1"), { status: 429, code: "LIMITER_OWN_429" }, "the wrong guess did not spend it");
    assert.deepEqual(await get("fail=1"), { status: 429, code: "LIMITER_OWN_429" }, "a limiter's own 429 refunded itself");
  } finally {
    await close();
  }
});

test("a shed 429 refunds a mail budget whose successes still count", async () => {
  const { get, close } = await budgeted("shedRefundMail");
  try {
    assert.deepEqual(await get("shed=1"), { status: 429, code: "RATE_LIMITED" });
    assert.equal((await get("")).status, 202, "the shed spent the mail budget");
    assert.deepEqual(await get(""), { status: 429, code: "LIMITER_OWN_429" }, "the mailed success did not spend it");
  } finally {
    await close();
  }
});

test("a successful request still refunds a skip-successful budget, shed mark or not", async () => {
  const { get, close } = await budgeted("shedRefundSuccess", true);
  try {
    assert.equal((await get("")).status, 202);
    assert.equal((await get("fail=1")).status, 401, "the success spent the budget");
    assert.deepEqual(await get("fail=1"), { status: 429, code: "LIMITER_OWN_429" });
  } finally {
    await close();
  }
});

test("queue depth and sheds are exposed for alerting", async () => {
  const depth = await register.getSingleMetric("argon2_queue_depth")!.get();
  assert.equal(depth.values[0]?.value, 0);
  const shed = await register.getSingleMetric("argon2_shed_total")!.get();
  assert.ok((shed.values[0]?.value ?? 0) >= 1, "the gate test above shed one");
});
