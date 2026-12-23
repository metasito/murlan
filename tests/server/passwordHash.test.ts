// server/http/passwordHash.ts: what a stored password is, what still verifies, and that checking one
// never holds the event loop every table on the instance runs on.
import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { syncBuiltinESMExports } from "node:module";
import { performance } from "node:perf_hooks";
import bcrypt from "bcryptjs";
import { hashPassword, spendVerifyCost, verifyPassword } from "../../server/http/passwordHash.ts";

const PASSWORD = "murlan-test-pw";

test("a hash names its own algorithm and cost, is salted, and verifies only its password", async () => {
  const [one, two] = await Promise.all([hashPassword(PASSWORD), hashPassword(PASSWORD)]);
  assert.match(one, /^\$argon2id\$v=19\$m=19456,t=2,p=1\$[A-Za-z0-9+/]{22}\$[A-Za-z0-9+/]{43}$/);
  assert.notEqual(one, two);
  assert.deepEqual(await verifyPassword(PASSWORD, one), { ok: true, outdated: false });
  assert.deepEqual(await verifyPassword("wrong", one), { ok: false, outdated: false });
});

test("a bcrypt hash still verifies, and is outdated", async () => {
  const stored = await bcrypt.hash(PASSWORD, 4);
  assert.deepEqual(await verifyPassword(PASSWORD, stored), { ok: true, outdated: true });
  assert.equal((await verifyPassword("wrong", stored)).ok, false);
});

test("an argon2id hash of another cost verifies by the cost it names, and is outdated", async () => {
  // RFC 9106's reference implementation: argon2id, m=256, t=2, p=1, "password" salted with "somesalt".
  const stored = "$argon2id$v=19$m=256,t=2,p=1$c29tZXNhbHQ$nf65EOgLrQMR/uIPnA4rEsF5h7TKyQwu9U1bMCHGi/4";
  assert.deepEqual(await verifyPassword("password", stored), { ok: true, outdated: true });
});

test("a stored value that is no hash refuses rather than throws", async () => {
  for (const stored of ["", "x", "$argon2id$v=19$m=19456,t=2,p=1$", "$argon2i$v=19$m=256,t=2,p=1$c29tc2FsdA$AAAA"]) {
    assert.equal((await verifyPassword(PASSWORD, stored)).ok, false, stored);
  }
});

test("ten checks at once leave the event loop idle", async () => {
  const stored = await hashPassword(PASSWORD);
  const before = performance.eventLoopUtilization();
  await Promise.all(Array.from({ length: 10 }, () => verifyPassword(PASSWORD, stored)));
  const { utilization } = performance.eventLoopUtilization(before);
  assert.ok(utilization < 0.5, `hashing kept the loop ${(utilization * 100).toFixed(0)}% busy`);
});

/** What `work` asks of Node's argon2: each call's cost, and the most calls running at once. */
async function argon2Calls(t: TestContext, work: () => Promise<unknown>) {
  const real = crypto.argon2;
  const costs: Record<string, unknown>[] = [];
  let running = 0;
  let peak = 0;
  t.mock.method(crypto, "argon2", ((algorithm, { message, nonce, ...cost }, done) => {
    costs.push({ algorithm, saltBytes: (nonce as Buffer).length, ...cost });
    peak = Math.max(peak, ++running);
    real(algorithm, { message, nonce, ...cost }, (err, tag) => {
      running--;
      done(err, tag);
    });
  }) as typeof crypto.argon2);
  syncBuiltinESMExports();
  try {
    await work();
  } finally {
    t.mock.restoreAll();
    syncBuiltinESMExports();
  }
  return { costs, peak };
}

test("a queue of checks leaves libuv threads for files and DNS", async (t) => {
  const stored = await hashPassword(PASSWORD);
  const { costs, peak } = await argon2Calls(t, () =>
    Promise.all(Array.from({ length: 12 }, () => verifyPassword(PASSWORD, stored))));
  assert.equal(costs.length, 12);
  assert.equal(peak, 2, "of libuv's four threads");
});

test("the decoy costs what a check costs", async (t) => {
  const stored = await hashPassword(PASSWORD);
  const check = await argon2Calls(t, () => verifyPassword("wrong", stored));
  const decoy = await argon2Calls(t, spendVerifyCost);
  assert.equal(check.costs.length, 1);
  assert.deepEqual(decoy.costs, check.costs);
});
