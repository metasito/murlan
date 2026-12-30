// server/http/passwordHash.ts: what a stored password is, what still verifies, and that checking one
// never holds the event loop every table on the instance runs on.
import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { syncBuiltinESMExports } from "node:module";
import { availableParallelism } from "node:os";
import { performance } from "node:perf_hooks";
import {
  argon2MaxWaiting,
  checkArgon2Env,
  argon2QueueDepth,
  argon2ShedTotal,
  hashPassword,
  PasswordHashQueueFullError,
  spendVerifyCost,
  verifyPassword,
} from "../../server/http/passwordHash.ts";

const PASSWORD = "murlan-test-pw";
const AT_ONCE = availableParallelism() === 1 ? 1 : 2;

test("a hash names its own algorithm and cost, is salted, and verifies only its password", async () => {
  const [one, two] = await Promise.all([hashPassword(PASSWORD), hashPassword(PASSWORD)]);
  assert.match(one, /^\$argon2id\$v=19\$m=19456,t=2,p=1\$[A-Za-z0-9+/]{22}\$[A-Za-z0-9+/]{43}$/);
  assert.notEqual(one, two);
  assert.deepEqual(await verifyPassword(PASSWORD, one), { ok: true, outdated: false });
  assert.deepEqual(await verifyPassword("wrong", one), { ok: false, outdated: false });
});

test("a hash in another algorithm's format refuses: greenfield, none was ever stored", async () => {
  const stored = "$2b$04$abcdefghijklmnopqrstuuVZp6JcJqJqJqJqJqJqJqJqJqJqJqJqJq";
  assert.deepEqual(await verifyPassword(PASSWORD, stored), { ok: false, outdated: true });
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

test("a stored hash naming a cost outside the envelope refuses without deriving", async (t) => {
  const salt = "A".repeat(22);
  const tag = "A".repeat(43);
  const stored = [
    `$argon2id$v=19$m=999999999,t=2,p=1$${salt}$${tag}`,
    `$argon2id$v=19$m=1234567,t=2,p=1$${salt}$${tag}`,
    `$argon2id$v=19$m=19456,t=99,p=1$${salt}$${tag}`,
    `$argon2id$v=19$m=19456,t=100,p=1$${salt}$${tag}`,
    `$argon2id$v=19$m=19456,t=2,p=99$${salt}$${tag}`,
    `$argon2id$v=19$m=19456,t=2,p=100$${salt}$${tag}`,
    `$argon2id$v=19$m=65536,t=5,p=1$${salt}$${tag}`,
    `$argon2id$v=19$m=19456,t=2,p=1$${"A".repeat(100)}$${tag}`,
    `$argon2id$v=19$m=19456,t=2,p=1$${salt}$${"A".repeat(200)}`,
  ];
  const { costs } = await argon2Calls(t, async () => {
    for (const value of stored) {
      assert.deepEqual(await verifyPassword(PASSWORD, value), { ok: false, outdated: true }, value);
    }
  });
  assert.equal(costs.length, 0, "an out-of-envelope stored hash was derived anyway");
});

test("a hash at the current cost with a nonstandard tag length verifies and is outdated", async () => {
  const nonce = crypto.randomBytes(16);
  const tag = await new Promise<Buffer>((resolve, reject) => {
    crypto.argon2(
      "argon2id",
      { message: PASSWORD, nonce, memory: 19_456, passes: 2, parallelism: 1, tagLength: 16 },
      (err, derived) => (err ? reject(err) : resolve(derived))
    );
  });
  const unpadded = (bytes: Buffer) => bytes.toString("base64").replace(/=+$/, "");
  const stored = `$argon2id$v=19$m=19456,t=2,p=1$${unpadded(nonce)}$${unpadded(tag)}`;
  assert.deepEqual(await verifyPassword(PASSWORD, stored), { ok: true, outdated: true });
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
  assert.equal(peak, AT_ONCE, "of libuv's four threads");
});

test("the decoy costs what a check costs", async (t) => {
  const stored = await hashPassword(PASSWORD);
  const check = await argon2Calls(t, () => verifyPassword("wrong", stored));
  const decoy = await argon2Calls(t, spendVerifyCost);
  const noPassword = await argon2Calls(t, () => verifyPassword("wrong", null));
  assert.deepEqual(noPassword.costs, check.costs, "an account with no password answers faster");
  assert.equal(check.costs.length, 1);
  assert.deepEqual(decoy.costs, check.costs);
});

test("the waiting bound is config-settable and refuses a value that is no bound", () => {
  assert.equal(argon2MaxWaiting(undefined), 16);
  assert.equal(argon2MaxWaiting(""), 16);
  assert.equal(argon2MaxWaiting("0"), 0, "zero sheds as soon as every running slot is busy");
  assert.equal(argon2MaxWaiting("64"), 64);
  for (const raw of ["-1", "1.5", "many", "100000"]) {
    assert.throws(() => argon2MaxWaiting(raw), /MURLAN_ARGON2_MAX_WAITING/, raw);
  }
});

test("the boot check refuses an invalid waiting bound before the first login can meet it", () => {
  assert.equal(checkArgon2Env({}), 16);
  assert.equal(checkArgon2Env({ MURLAN_ARGON2_MAX_WAITING: "0" }), 0);
  assert.equal(checkArgon2Env({ MURLAN_ARGON2_MAX_WAITING: "1024" }), 1024);
  for (const raw of ["-1", "1.5", "many", "1025"]) {
    assert.throws(() => checkArgon2Env({ MURLAN_ARGON2_MAX_WAITING: raw }), /MURLAN_ARGON2_MAX_WAITING/, raw);
  }
});

test("past the waiting bound a derivation is shed at once and does no work", async (t) => {
  const saved = process.env.MURLAN_ARGON2_MAX_WAITING;
  process.env.MURLAN_ARGON2_MAX_WAITING = "1";
  const shedBefore = argon2ShedTotal();
  try {
    let depthWhileFull = -1;
    let results: PromiseSettledResult<string>[] = [];
    const { costs } = await argon2Calls(t, async () => {
      const attempts = Array.from({ length: AT_ONCE + 2 }, () => hashPassword(PASSWORD));
      depthWhileFull = argon2QueueDepth();
      results = await Promise.allSettled(attempts);
    });
    assert.equal(depthWhileFull, 1, "one waiting, the one past it shed");
    assert.equal(results.filter((r) => r.status === "fulfilled").length, AT_ONCE + 1);
    const shed = results.find((r) => r.status === "rejected") as PromiseRejectedResult;
    assert.ok(shed.reason instanceof PasswordHashQueueFullError);
    assert.ok(shed.reason.retryAfterSeconds >= 1);
    assert.equal(costs.length, AT_ONCE + 1, "the shed request derived nothing");
    assert.equal(argon2ShedTotal(), shedBefore + 1);
    assert.equal(argon2QueueDepth(), 0);
  } finally {
    if (saved === undefined) delete process.env.MURLAN_ARGON2_MAX_WAITING;
    else process.env.MURLAN_ARGON2_MAX_WAITING = saved;
  }
});
