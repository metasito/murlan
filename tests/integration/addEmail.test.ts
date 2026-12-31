// tests/integration/addEmail.test.ts — #863, the existing-account email
// migration nudge: an account that predates the email requirement
// (`email IS NULL`) adds and verifies one, per
// docs/adr/0007-account-recovery-email-verification-and-password-reset.md, Box 1.
import { test, before, after, describe } from "node:test";
import assert from "node:assert/strict";
import { startTestServer, hasDatabase, skipMessage, type TestServer } from "../helpers/testServer.ts";
import { register, waitForPendingCode } from "../helpers/client.ts";
import { holdRowLock, whileUserLocked } from "../helpers/userLock.ts";
import { db } from "../../server/store/db.ts";
import { replaceEmailVerifyCode, redeemAuthCode } from "../../server/http/authTokens.ts";
import { users, authTokens } from "../../shared/schema.ts";
import { eq, and } from "drizzle-orm";

describe("add-email migration nudge", { skip: hasDatabase() ? false : skipMessage() }, () => {
  let server: TestServer;
  before(async () => {
    server = await startTestServer();
  });
  after(async () => {
    if (server) await server.stop();
  });

  function addEmail(cookie: string, email: string) {
    return fetch(`${server.url}/api/auth/add-email`, {
      method: "POST",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({ email }),
    });
  }

  function me(cookie: string) {
    return fetch(`${server.url}/api/auth/me`, { headers: { cookie } });
  }

  /**
   * register() always sends an email now (#861 requires one at signup), so a
   * pre-#861 beta account — `email IS NULL` — is simulated the same way the
   * design doc frames it: an existing row this ticket never touches at
   * signup time, only afterwards.
   */
  async function legacyAccount(username: string) {
    const { user, cookie } = await register(server, username);
    await db().update(users).set({ email: null, emailVerifiedAt: null }).where(eq(users.id, user.id));
    // register() already minted its own email_verify token; a real legacy
    // account predates that flow entirely, so drop it rather than count it
    // alongside the one add-email mints. Registration replies *before* that
    // mint (server/http/routes/auth.ts, so a provider outage cannot delay the reply),
    // so the row is not there yet when register() resolves — deleting without
    // waiting for it leaves it to land afterwards and be counted.
    await waitForPendingCode(user.id);
    await db().delete(authTokens).where(eq(authTokens.userId, user.id));
    return { user, cookie };
  }

  test("an account with no email can add one, and it mints exactly one email_verify token", async () => {
    const { user, cookie } = await legacyAccount("nudge_add");
    const res = await addEmail(cookie, "nudge_add@example.test");
    const text = await res.text();
    assert.equal(res.status, 200, text);
    const body = JSON.parse(text);
    assert.equal(body.email, "nudge_add@example.test");
    assert.equal(body.emailVerified, false);
    const rows = await db()
      .select()
      .from(authTokens)
      .where(and(eq(authTokens.userId, user.id), eq(authTokens.purpose, "email_verify")));
    assert.equal(rows.length, 1, "add-email must mint exactly one email_verify token");
    assert.equal(rows[0]!.usedAt, null);
  });

  // #900 review: two live email_verify codes for one user is the
  // precondition for an address-takeover escalation — redeem one and lose
  // the race (email cleared to NULL), then add-email a different address
  // and redeem the still-live second one, verifying an address never
  // proven. Exercised directly against authTokens.ts rather than through
  // the race above, so this fails on the mechanism regressing even if the
  // race that first surfaced it never reproduces.
  test("minting a second email_verify code invalidates the first, unconditionally", async () => {
    const { user } = await register(server, "nudge_invalidate");
    await waitForPendingCode(user.id);
    const email = user.email!;

    const first = await replaceEmailVerifyCode({ userId: user.id, email, ttlMs: 60_000 });
    const second = await replaceEmailVerifyCode({ userId: user.id, email, ttlMs: 60_000 });

    const redeemedFirst = await redeemAuthCode({ email, purpose: "email_verify", code: first });
    assert.equal(redeemedFirst, null, "an outstanding sibling code must not survive a fresh mint");

    const redeemedSecond = await redeemAuthCode({ email, purpose: "email_verify", code: second });
    assert.equal(redeemedSecond, user.id, "the latest mint must still redeem normally");
  });

  test("the minted code redeems through the same /api/auth/verify-email route signup uses — no second endpoint", async () => {
    const { user, cookie } = await legacyAccount("nudge_reuse");
    const email = "nudge_reuse@example.test";
    const addRes = await addEmail(cookie, email);
    assert.equal(addRes.status, 200, await addRes.text());

    // The raw code is only ever mailed, never returned in the response (same
    // as register's own mint) — mint an equivalent one directly to drive the
    // shared redemption path add-email's mint call feeds in production.
    const code = await replaceEmailVerifyCode({ userId: user.id, email, ttlMs: 60_000 });

    const verifyRes = await fetch(`${server.url}/api/auth/verify-email`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email, code }),
    });
    assert.equal(verifyRes.status, 200, await verifyRes.text());

    const meRes = await me(cookie);
    const meBody = await meRes.json();
    assert.equal(meBody.emailVerified, true, "verify-email must be the route that flips emailVerifiedAt for an added email too");

    const direct = await redeemAuthCode({ email, purpose: "email_verify", code });
    assert.equal(direct, null, "the code must be single-use through the shared redeem path");
  });

  // #897: an unverified email is a claim, not a possession
  // (users_email_verified_lower_uq, shared/schema.ts) — setEmail only ever
  // touches this account's own row, never the other one's emailVerifiedAt,
  // so the partial index has nothing to enforce here regardless of whether
  // the address is already taken, verified or not. The conflict this used
  // to catch at add-email time now surfaces at verify-email time instead —
  // see the two tests below.
  test("submitting an email already claimed (unverified) elsewhere succeeds — it is a second claim, not a takeover", async () => {
    await register(server, "nudge_owner");
    const { cookie } = await legacyAccount("nudge_dup");
    const res = await addEmail(cookie, "NUDGE_OWNER@Example.Test");
    const text = await res.text();
    assert.equal(res.status, 200, text);
    assert.equal(JSON.parse(text).email, "NUDGE_OWNER@Example.Test");

    const meRes = await me(cookie);
    const meBody = await meRes.json();
    assert.equal(meBody.email, "NUDGE_OWNER@Example.Test");
    assert.equal(meBody.emailVerified, false);
  });

  test("verifying a claim against an address already verified elsewhere is refused, and clears this account's email", async () => {
    const { user: owner, cookie: ownerCookie } = await register(server, "nudge_verified_owner");
    await waitForPendingCode(owner.id);
    const ownerCode = await replaceEmailVerifyCode({
      userId: owner.id,
      email: owner.email!,
      ttlMs: 60_000,
    });
    const ownerVerify = await fetch(`${server.url}/api/auth/verify-email`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: owner.email, code: ownerCode }),
    });
    assert.equal(ownerVerify.status, 200, await ownerVerify.text());

    const { user: claimant, cookie } = await legacyAccount("nudge_race");
    const claimedEmail = "NUDGE_VERIFIED_OWNER@Example.Test";
    const addRes = await addEmail(cookie, claimedEmail);
    assert.equal(
      addRes.status,
      200,
      `claiming it is still allowed — only verifying it isn't: ${await addRes.text()}`
    );

    // Same reason register()'s and legacyAccount()'s own callers do this
    // rather than reading a stored code back: only its hash is persisted.
    const claimCode = await replaceEmailVerifyCode({
      userId: claimant.id,
      email: claimedEmail,
      ttlMs: 60_000,
    });

    const verifyRes = await fetch(`${server.url}/api/auth/verify-email`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: claimedEmail, code: claimCode }),
    });
    const verifyText = await verifyRes.text();
    assert.equal(verifyRes.status, 409, verifyText);
    assert.equal(JSON.parse(verifyText).code, "EMAIL_VERIFIED_ELSEWHERE");

    const meRes = await me(cookie);
    const meBody = await meRes.json();
    assert.equal(meBody.email, null, "the losing claim's email must be cleared, not left colliding");

    const ownerMeRes = await me(ownerCookie);
    const ownerMeBody = await ownerMeRes.json();
    assert.equal(ownerMeBody.emailVerified, true, "the first verifier keeps the address");
  });

  const verify = (email: string, code: string, cookie = "") =>
    fetch(`${server.url}/api/auth/verify-email`, {
      method: "POST",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({ email, code }),
    });

  test("an address not verified yet is replaced, and the code sent to it verifies nothing any more", async () => {
    const { user, cookie } = await register(server, "nudge_typo");
    await waitForPendingCode(user.id);
    const old = user.email!;
    const oldCode = await replaceEmailVerifyCode({ userId: user.id, email: old, ttlMs: 60_000 });

    const res = await addEmail(cookie, "nudge_right@example.test");
    const text = await res.text();
    assert.equal(res.status, 200, text);
    assert.equal(JSON.parse(text).email, "nudge_right@example.test");

    const live = await db()
      .select()
      .from(authTokens)
      .where(and(eq(authTokens.userId, user.id), eq(authTokens.purpose, "email_verify")));
    assert.equal(live.length, 1, "the new address has the one code there is");

    for (const [email, from] of [[old, ""], [old, cookie], ["nudge_right@example.test", cookie]] as const) {
      assert.equal((await verify(email, oldCode, from)).status, 400);
    }
    const body = await (await me(cookie)).json();
    assert.equal(body.email, "nudge_right@example.test");
    assert.equal(body.emailVerified, false);

    const code = await replaceEmailVerifyCode({ userId: user.id, email: "nudge_right@example.test", ttlMs: 60_000 });
    assert.equal((await verify("nudge_right@example.test", code)).status, 200);
  });

  test("a verified address is not changed, and its account is sent no code", async () => {
    const { user, cookie } = await register(server, "nudge_verified");
    await waitForPendingCode(user.id);
    await db().delete(authTokens).where(eq(authTokens.userId, user.id));
    await db().update(users).set({ emailVerifiedAt: new Date() }).where(eq(users.id, user.id));

    const res = await addEmail(cookie, "nudge_other@example.test");
    const text = await res.text();
    assert.equal(res.status, 409, text);
    assert.equal(JSON.parse(text).code, "EMAIL_ALREADY_VERIFIED");
    assert.equal((await (await me(cookie)).json()).email, user.email);
    assert.equal((await db().select().from(authTokens).where(eq(authTokens.userId, user.id))).length, 0);
  });

  // The route's own look at the account is over before the lock is; what it writes is judged under it.
  test("an address verified while its replacement waits is kept", async () => {
    const { user, cookie } = await register(server, "nudge_verified_first");
    await waitForPendingCode(user.id);
    const verifying = await holdRowLock("UPDATE users SET email_verified_at = now() WHERE id = $1", [user.id]);
    const asked = addEmail(cookie, "nudge_late@example.test");
    await verifying.waitForBlocked(1).finally(verifying.release);
    const res = await asked;
    assert.equal(res.status, 409);
    assert.equal((await (await me(cookie)).json()).email, user.email);
  });

  test("a signed-out request is rejected", async () => {
    const res = await addEmail("", "nobody@example.test");
    assert.equal(res.status, 401);
  });

  test("concurrent add-email calls leave at most one live email_verify row", async () => {
    const { user, cookie } = await legacyAccount("nudge_concurrent");
    await Promise.all([
      addEmail(cookie, "nudge_concurrent_a@example.test"),
      addEmail(cookie, "nudge_concurrent_b@example.test"),
    ]);
    const live = await server.query(
      "SELECT 1 FROM auth_tokens WHERE user_id = $1 AND purpose = 'email_verify' AND used_at IS NULL",
      [user.id]
    );
    assert.ok(live.length <= 1, `${live.length} live codes`);
  });

  test("two mints for one user wait on its row lock, and one code survives", async () => {
    const { user } = await register(server, "nudge_lock");
    await waitForPendingCode(user.id);
    const mint = () => replaceEmailVerifyCode({ userId: user.id, email: user.email!, ttlMs: 60_000 });
    await whileUserLocked([user.id], () => [mint(), mint()]);
    const rows = await server.query("SELECT 1 FROM auth_tokens WHERE user_id = $1 AND purpose = 'email_verify'", [
      user.id,
    ]);
    assert.equal(rows.length, 1);
  });

  test("a code minted for one address does not verify the address the account holds now", async () => {
    const { user, cookie } = await legacyAccount("nudge_moved");
    const minted = "nudge_moved_a@example.test";
    const code = await replaceEmailVerifyCode({ userId: user.id, email: minted, ttlMs: 60_000 });
    await server.query("UPDATE users SET email = 'nudge_moved_b@example.test' WHERE id = $1", [user.id]);

    const res = await fetch(`${server.url}/api/auth/verify-email`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: minted, code }),
    });
    assert.equal(res.status, 400, await res.text());

    const meBody = await (await me(cookie)).json();
    assert.equal(meBody.email, "nudge_moved_b@example.test");
    assert.equal(meBody.emailVerified, false);
  });
});
