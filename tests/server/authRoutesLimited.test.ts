// tests/server/authRoutesLimited.test.ts — #892: rate limiting is a per-route
// decision with no enforced default. Two `/api/auth/*` routes shipped with
// none at all (verify-email, change-password) and were only found by a
// review agent reading every mounting by hand. This is that reading, done
// once and pinned: every `/api/auth/*` route, and every route naming any
// limiter, names exactly the limiters written in tests/helpers/routeLimiters.ts.
import { test } from "node:test";
import assert from "node:assert/strict";
import { allRouteCalls } from "../helpers/routeSources.ts";
import { LIMITERS } from "../helpers/routeLimiters.ts";

test("every auth route and every limited route names exactly its written limiters", () => {
  const isLimiter = (name: string) => /Limiter$/.test(name);
  const found = Object.fromEntries(
    allRouteCalls()
      .filter((m) => m.route.includes(" /api/auth/") || m.middleware.some(isLimiter))
      .map((m) => [m.route, m.middleware.filter(isLimiter)])
  );
  assert.deepEqual(
    found,
    LIMITERS,
    "a route's limiters changed — update LIMITERS deliberately rather than widening the check"
  );
});

/** GETs a signed-in read limiter would be wrong for. */
const UNLIMITED_READS = [
  // The app asks it to learn whether it is signed in at all, and it reads one row by its key.
  "GET /api/auth/me",
  // The owner's alone, and it reads two constants.
  "GET /api/admin/version",
];

/** Destroys the caller's own session, and a caller without one costs no query. */
const UNLIMITED_WRITES = ["POST /api/auth/logout"];

test("every write under /api names a limiter", () => {
  const writes = allRouteCalls().filter((m) => /^(POST|PUT|PATCH|DELETE) \/api\//.test(m.route));
  assert.ok(writes.length >= 25, `only ${writes.length} writes were found`);
  const unlimited = writes.filter((m) => !m.middleware.some((name) => /Limiter$/.test(name))).map((m) => m.route);
  assert.deepEqual(unlimited, UNLIMITED_WRITES);
});

test("every GET under /api names a limiter", () => {
  const gets = allRouteCalls().filter((m) => m.route.startsWith("GET /api/"));
  assert.ok(gets.length >= 17, `only ${gets.length} GET routes were found`);
  const unlimited = gets.filter((m) => !m.middleware.some((name) => /Limiter$/.test(name))).map((m) => m.route);
  assert.deepEqual(unlimited.sort(), [...UNLIMITED_READS].sort());
});
