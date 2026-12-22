// server/http/passwordHash.ts: what a stored password is, what still verifies, and that checking one
// never holds the event loop every table on the instance runs on.
import { test } from "node:test";
import assert from "node:assert/strict";
import { stat } from "node:fs/promises";
import path from "node:path";
import { performance } from "node:perf_hooks";
import bcrypt from "bcryptjs";
import { hashPassword, spendVerifyCost, verifyPassword } from "../../server/http/passwordHash.ts";
import { sourcesUnder } from "../helpers/sourceScan.ts";

const REPO = path.resolve(import.meta.dirname, "..", "..");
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

test("a queue of checks leaves libuv threads for files and DNS", async () => {
  const stored = await hashPassword(PASSWORD);
  let finished = 0;
  const checks = Array.from({ length: 12 }, () => verifyPassword(PASSWORD, stored).then(() => finished++));
  await new Promise(setImmediate);
  await stat(REPO);
  assert.equal(finished, 0, "a file read waited behind the hashes");
  await Promise.all(checks);
  assert.equal(finished, 12);
});

test("the decoy costs what a check costs", async () => {
  const stored = await hashPassword(PASSWORD);
  const time = async (work: () => Promise<unknown>) => {
    const samples: number[] = [];
    for (let i = 0; i < 7; i++) {
      const from = performance.now();
      await work();
      samples.push(performance.now() - from);
    }
    return samples.sort((a, b) => a - b)[3]!;
  };
  const real = await time(() => verifyPassword("wrong", stored));
  const decoy = await time(spendVerifyCost);
  assert.ok(decoy > real / 2 && decoy < real * 2, `decoy ${decoy.toFixed(1)}ms, real ${real.toFixed(1)}ms`);
});

test("server/http/passwordHash.ts is the only file that hashes a password", () => {
  const sources = sourcesUnder(REPO, ["server", "scripts"], /\.(ts|mjs|js)$/);
  const hashes = sources.filter(([, text]) => /["']bcrypt(js)?["']|\b(argon2|scrypt|pbkdf2)(Sync)?\b/.test(text)).map(([file]) => file);
  assert.ok(sources.some(([file]) => file === "scripts/reset-password.mjs"), "the scan never read the reset script");
  assert.deepEqual(hashes, ["server/http/passwordHash.ts"]);
});
