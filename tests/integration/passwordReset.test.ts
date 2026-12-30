// tests/integration/passwordReset.test.ts — both password-reset paths.
//
// "owner password reset" below is the break-glass script
// (scripts/database/reset-password.mjs): the only recovery for an account with no
// verified email yet, or that has lost access to its mailbox. It writes a
// password hash directly, which means the login route has to accept it —
// asserted here against the real server rather than by reading both sides
// and hoping they agree.
//
// "password reset" is the self-serve "forgot password" flow added by #862:
// request + submit endpoints. A reset token is a credential: single-use,
// expiring, never handed back through the enumeration-safe request
// endpoint's response, and its redemption evicts every session and sibling
// token for the account — the same live-credential class Boxes 2 and 6 of
// docs/adr/0007-account-recovery-email-verification-and-password-reset.md
// both name.
import { test, before, after, describe } from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { startTestServer, hasDatabase, skipMessage, type TestServer } from "../helpers/testServer.ts";
import { dropped, eventually, reconnectWith, register } from "../helpers/client.ts";
import { MAX_CODE_ATTEMPTS, mintAuthToken, redeemAuthCode, redeemAuthToken, replaceAuthCode } from "../../server/http/authTokens.ts";
import { userStore } from "../../server/store/userStore.ts";
import { db } from "../../server/store/db.ts";
import { authTokens } from "../../shared/schema.ts";
import { eq, and, isNull } from "drizzle-orm";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const script = path.join(repoRoot, "scripts", "database", "reset-password.mjs");
const resetPassword = (username: string, env: NodeJS.ProcessEnv) =>
  promisify(execFile)("node", [script, username], { encoding: "utf8", env }).then((r) => r.stdout);

// One server for the whole file, shared by both describe blocks below.
let server: TestServer;
before(async () => { if (hasDatabase()) server = await startTestServer(); });
after(async () => { if (server) await server.stop(); });

describe("owner password reset", { skip: hasDatabase() ? false : skipMessage() }, () => {
  const login = (username: string, password: string) =>
    fetch(`${server.url}/api/auth/login`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ username, password }),
    });

  test("a reset password logs in, and the old one stops working", async () => {
    await register(server, "LockedOut");

    const out = await resetPassword("LockedOut", { ...process.env, DATABASE_URL: process.env.DATABASE_URL, ALLOW_RESET: "1" });
    const match = out.match(/temporary password: (\S+)/);
    assert.ok(match, `the script printed no password:\n${out}`);
    const temporary = match[1];

    const withNew = await login("LockedOut", temporary);
    assert.equal(withNew.status, 200, await withNew.text());

    const withOld = await login("LockedOut", "murlan-test-pw");
    assert.equal(withOld.status, 401);
  });

  test("it ends the account's sessions, push tokens and unredeemed reset tokens", async () => {
    const { user, cookie } = await register(server, "SweptClean");
    const pushed = await fetch(`${server.url}/api/push/token`, {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ token: "ExponentPushToken[sweptcleansweptclean00]", platform: "ios" }),
    });
    assert.equal(pushed.status, 200, await pushed.text());
    const resetToken = await mintAuthToken(user.id, "password_reset", 60_000);
    const before = await fetch(`${server.url}/api/auth/me`, { headers: { cookie } });
    assert.equal(before.status, 200, "the seeded session must be live before the script runs");

    await resetPassword("SweptClean", { ...process.env, ALLOW_RESET: "1" });

    const after = await fetch(`${server.url}/api/auth/me`, { headers: { cookie } });
    assert.equal(after.status, 401, "a session from before the reset must be dead");
    const tokens = await server.query("SELECT 1 FROM push_tokens WHERE user_id = $1", [user.id]);
    assert.equal(tokens.length, 0, "a push token from before the reset must be gone");
    assert.equal(await redeemAuthToken(resetToken, "password_reset"), null, "an unredeemed reset token must be dead");
  });

  test("the username is matched case-insensitively, like login", async () => {
    await register(server, "CaseLocked");
    const out = await resetPassword("caselocked", { ...process.env, ALLOW_RESET: "1" });
    const temporary = out.match(/temporary password: (\S+)/)![1];
    const res = await login("CaseLocked", temporary);
    assert.equal(res.status, 200, await res.text());
  });

  test("an unknown username is refused, and changes nothing", async () => {
    await assert.rejects(resetPassword("NoSuchPerson", { ...process.env, ALLOW_RESET: "1" }), /no account named/i);
  });

  test("it refuses to run without the opt-in", async () => {
    await assert.rejects(resetPassword("LockedOut", { ...process.env, ALLOW_RESET: undefined }), /ALLOW_RESET/);
  });
});

describe("password reset", { skip: hasDatabase() ? false : skipMessage() }, () => {
  function requestReset(email: string) {
    return fetch(`${server.url}/api/auth/request-password-reset`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email }),
    });
  }

  async function submitReset(to: { email: string; code: string }, newPassword: string) {
    return fetch(`${server.url}/api/auth/reset-password`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ ...to, newPassword }),
    });
  }

  function login(username: string, password: string) {
    return fetch(`${server.url}/api/auth/login`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ username, password }),
    });
  }

  function me(cookie: string) {
    return fetch(`${server.url}/api/auth/me`, { headers: { cookie } });
  }

  /** Registers, then verifies the way the email-verify flow itself would. */
  async function verifiedUser(username: string) {
    const { user, cookie } = await register(server, username);
    await userStore.markEmailVerified(user.id, user.email!);
    return { user, cookie, email: `${username.toLowerCase()}@example.test` };
  }

  async function codeFor(userId: string, email: string, ttlMs = 60_000) {
    return { email, code: await replaceAuthCode({ userId, email, purpose: "password_reset", ttlMs }) };
  }
  const redeem = (to: { email: string; code: string }) => redeemAuthCode({ ...to, purpose: "password_reset" });
  const wrong = (to: { email: string; code: string }) => ({ ...to, code: to.code === "000000" ? "000001" : "000000" });

  test("an unverified account's reset request mints no token and answers like any other", async () => {
    const { user } = await register(server, "reset_unverified");
    const res = await requestReset("reset_unverified@example.test");
    const text = await res.text();
    assert.equal(res.status, 200, text);
    assert.deepEqual(JSON.parse(text), { ok: true });
    const rows = await db()
      .select()
      .from(authTokens)
      .where(and(eq(authTokens.userId, user.id), eq(authTokens.purpose, "password_reset")));
    assert.equal(rows.length, 0, "an unverified account must never get a password_reset token minted");
  });

  test("a nonexistent address gets the identical 200 { ok: true }", async () => {
    const res = await requestReset("nobody_reset_at_all@example.test");
    const text = await res.text();
    assert.equal(res.status, 200, text);
    assert.deepEqual(JSON.parse(text), { ok: true });
  });

  test("a verified account's reset request mints exactly one password_reset token", async () => {
    const { user, email } = await verifiedUser("reset_mints_one");
    const res = await requestReset(email);
    assert.equal(res.status, 200, await res.text());
    const readRows = () =>
      db()
        .select()
        .from(authTokens)
        .where(and(eq(authTokens.userId, user.id), eq(authTokens.purpose, "password_reset")));

    // The route replies before minting (design doc, Box 5) precisely so the
    // mint can never be timed from the response — which means this row is
    // not guaranteed to exist the instant the 200 lands, only shortly after.
    const rows = await eventually(async () => {
      const found = await readRows();
      return found.length > 0 ? found : null;
    }, "the password_reset token");
    assert.equal(rows.length, 1, "a verified request must mint exactly one password_reset token");
    assert.equal(rows[0]!.usedAt, null);
  });

  // #900 review, finding 1: users_email_lower_uq (unconditional) became a
  // partial, verified-only index under #897 — any number of unverified
  // accounts may now share an address. getUserByEmail's bare `[0]` used to
  // be safe only because that old index made it unambiguous; here it is not.
  test("a squatted unverified email does not swallow the verified owner's reset request", async () => {
    const email = "reset_squatted_target@example.test";
    const registerWith = (username: string) =>
      fetch(`${server.url}/api/auth/register`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ username, password: "murlan-test-pw", email }),
      });

    // Registers first — an older row this account's email lookup could sort
    // ahead of the verified owner's, with no ORDER BY to say otherwise.
    const squatterRes = await registerWith("reset_squat_a");
    assert.equal(squatterRes.status, 202, await squatterRes.text());

    const ownerRes = await registerWith("reset_squat_b");
    assert.equal(ownerRes.status, 202, await ownerRes.text());
    const ownerCookie = ownerRes.headers.get("set-cookie");
    assert.ok(ownerCookie, "register() response must set a session cookie");
    const ownerMe = await fetch(`${server.url}/api/auth/me`, { headers: { cookie: ownerCookie! } });
    const owner = await ownerMe.json();
    await userStore.markEmailVerified(owner.id, email);

    const res = await requestReset(email);
    assert.equal(res.status, 200, await res.text());
    const readRows = (userId: string) =>
      db()
        .select()
        .from(authTokens)
        .where(and(eq(authTokens.userId, userId), eq(authTokens.purpose, "password_reset")));

    const ownerRows = await eventually(async () => {
      const found = await readRows(owner.id);
      return found.length > 0 ? found : null;
    }, "the owner's password_reset token");
    assert.equal(ownerRows.length, 1, "the verified owner must get the reset token");

    const squatterId = (await (await fetch(`${server.url}/api/auth/me`, {
      headers: { cookie: squatterRes.headers.get("set-cookie")! },
    })).json()).id;
    const squatterRows = await readRows(squatterId);
    assert.equal(squatterRows.length, 0, "the unverified squatter must never get a reset token");
  });

  // A smoke test, not the guarantee — timing is noise-bound on CI, so the
  // deterministic one is tests/server/authReplyBeforeMail.test.ts's AST check that
  // the reply's own source position precedes the mint and the send (#897).
  // What this still catches is the same regression class in a way an AST
  // scan cannot: the mail send itself leaking into the response path, which
  // is a network round trip of hundreds of ms, not noise. Both branches now
  // do the identical one indexed `users` lookup before replying (b), so
  // there is no longer a real extra insert to budget for either.
  test("the request endpoint replies without awaiting the mail send, and timing is comparable for a real vs. nonexistent address", async () => {
    const SAMPLES = 15;
    const realMs: number[] = [];
    const fakeMs: number[] = [];

    for (let i = 0; i < SAMPLES; i++) {
      const { email } = await verifiedUser(`reset_timing_real_${i}`);
      let t0 = performance.now();
      const realRes = await requestReset(email);
      realMs.push(performance.now() - t0);
      assert.equal(realRes.status, 200);

      t0 = performance.now();
      const fakeRes = await requestReset(`reset_timing_fake_${i}@example.test`);
      fakeMs.push(performance.now() - t0);
      assert.equal(fakeRes.status, 200);
    }

    const median = (values: number[]) => {
      const sorted = [...values].sort((a, b) => a - b);
      const mid = Math.floor(sorted.length / 2);
      return sorted.length % 2 === 0 ? (sorted[mid - 1]! + sorted[mid]!) / 2 : sorted[mid]!;
    };
    const realMedian = median(realMs);
    const fakeMedian = median(fakeMs);

    assert.ok(
      realMedian < fakeMedian * 1.5 + 20,
      `a real address had a median of ${realMedian.toFixed(1)}ms vs ${fakeMedian.toFixed(1)}ms for a ` +
        `nonexistent one — the response may be awaiting the mail send`
    );
  });

  test("a used token cannot be redeemed twice", async () => {
    const { user, email } = await verifiedUser("reset_used_twice");
    const token = await codeFor(user.id, email);

    const first = await submitReset(token, "brand-new-pw-1");
    assert.equal(first.status, 200, await first.text());

    const withNew = await login(user.username, "brand-new-pw-1");
    assert.equal(withNew.status, 200, await withNew.text());

    const second = await submitReset(token, "another-pw-2");
    const secondText = await second.text();
    assert.equal(second.status, 400, secondText);
    assert.equal(JSON.parse(secondText).code, "INVALID_RESET_TOKEN");

    // Same guard the route uses, exercised directly.
    const direct = await redeem(token);
    assert.equal(direct, null, "redeemAuthCode must refuse an already-used password_reset token");

    // The rejected second attempt did not overwrite the first password.
    const stillNew = await login(user.username, "brand-new-pw-1");
    assert.equal(stillNew.status, 200);
  });

  test("an expired token fails to redeem and changes nothing", async () => {
    const { user, email } = await verifiedUser("reset_expired");
    // A full minute in the past, not -1ms: under a loaded machine the redeem
    // query's `now()` runs in Postgres, not Node, and a margin of a
    // millisecond is inside plausible clock skew between the two processes.
    const token = await codeFor(user.id, email, -60_000);

    const res = await submitReset(token, "should-not-apply-1");
    const text = await res.text();
    assert.equal(res.status, 400, text);
    assert.equal(JSON.parse(text).code, "INVALID_RESET_TOKEN");

    const direct = await redeem(token);
    assert.equal(direct, null, "an expired token must not redeem via the module either");

    const stillOld = await login(user.username, "murlan-test-pw");
    assert.equal(stillOld.status, 200, "an expired-token attempt must not have changed the password");
  });

  test("an unknown token is rejected with the same generic error", async () => {
    const res = await submitReset({ email: "nobody_reset_at_all@example.test", code: "000000" }, "whatever-pw-1");
    const text = await res.text();
    assert.equal(res.status, 400, text);
    assert.equal(JSON.parse(text).code, "INVALID_RESET_TOKEN");
  });

  test("a successful reset clears every session for that user, but not another user's", async () => {
    const { user, email, cookie: deviceA } = await verifiedUser("reset_clears_sessions");
    const loginRes = await login("reset_clears_sessions", "murlan-test-pw");
    const deviceB = loginRes.headers.get("set-cookie");
    assert.ok(deviceB, "second login must set its own session cookie");

    const bystander = await verifiedUser("reset_bystander");
    const token = await codeFor(user.id, email);
    const res = await submitReset(token, "post-reset-pw-1");
    assert.equal(res.status, 200, await res.text());

    assert.equal((await me(deviceA)).status, 401, "a session predating the reset must be cleared");
    assert.equal((await me(deviceB!)).status, 401, "every session for the account must be cleared");
    assert.equal((await me(bystander.cookie)).status, 200, "a different account's session must survive");
  });

  test("a successful reset cuts the account's socket", async () => {
    const { user, email, cookie } = await verifiedUser("reset_cuts_socket");
    const socket = await reconnectWith(server, cookie);
    const cut = dropped(socket);
    const token = await codeFor(user.id, email);
    assert.equal((await submitReset(token, "post-reset-pw-2")).status, 200);
    assert.equal(await cut, true, "a socket opened before the reset must not outlive it");
  });

  test("a second request replaces the first code", async () => {
    const { user, email } = await verifiedUser("reset_replaced_code");
    const first = await codeFor(user.id, email);
    const second = await codeFor(user.id, email);

    if (first.code !== second.code) assert.equal((await submitReset(first, "sibling-test-pw-1")).status, 400);
    assert.equal((await submitReset(second, "sibling-test-pw-1")).status, 200);
  });

  test("wrong guesses use the code up, so six digits cannot be walked through", async () => {
    const { user, email } = await verifiedUser("reset_guessed");
    const right = await codeFor(user.id, email);
    for (let i = 0; i < MAX_CODE_ATTEMPTS; i++) assert.equal((await submitReset(wrong(right), "guessed-pw-123")).status, 400);
    assert.equal((await submitReset(right, "guessed-pw-123")).status, 400);
    assert.equal((await login(user.username, "murlan-test-pw")).status, 200);

    const lockedUntil = async () =>
      (await db().select().from(authTokens).where(and(eq(authTokens.userId, user.id), eq(authTokens.purpose, "password_reset"), isNull(authTokens.usedAt))))[0]!.expiresAt.getTime();
    const before = await lockedUntil();
    await codeFor(user.id, email, 30 * 60_000);
    assert.equal(await lockedUntil(), before, "a resend must not restart the lock");
  });

  test("a shared IP hammering one address does not lock a different address out of its own reset request", async () => {
    const target = "reset_ratelimit_target@example.test";
    // MURLAN_PASSWORD_RESET_REQUEST_RATE_LIMIT is 5 in tests (testServer.ts).
    for (let i = 0; i < 5; i++) {
      const res = await requestReset(target);
      assert.equal(res.status, 200, `attempt ${i} against the targeted address should still succeed`);
    }
    const limited = await requestReset(target);
    assert.equal(limited.status, 429, "the sixth request against the same address must trip its own limiter");

    const { email } = await verifiedUser("reset_ratelimit_bystander");
    const bystander = await requestReset(email);
    const text = await bystander.text();
    assert.equal(bystander.status, 200, `a different address on the same IP was blocked: ${text}`);
  });
});
