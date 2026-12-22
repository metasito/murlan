// tests/integration/verifyEmailCode.test.ts — #925: a 6-digit code is a
// 1,000,000-value space, brute-forceable within its TTL unless guesses
// against one outstanding code are capped. MAX_CODE_ATTEMPTS is that cap,
// enforced inside redeemAuthCode (server/http/authTokens.ts) — wrong guesses,
// an unknown email, and a code guessed wrong too many times must all answer
// with the same generic INVALID_TOKEN failure the token flow already used.
import { test, before, after, describe } from "node:test";
import assert from "node:assert/strict";
import { startTestServer, hasDatabase, skipMessage, type TestServer } from "../helpers/testServer.ts";
import { register, waitForPendingCode } from "../helpers/client.ts";
import { replaceEmailVerifyCode, MAX_CODE_ATTEMPTS, redeemAuthCode } from "../../server/http/authTokens.ts";
import { db } from "../../server/store/db.ts";
import { authTokens, users } from "../../shared/schema.ts";
import { eq, inArray } from "drizzle-orm";

describe("verify-email code guessing is capped per credential", { skip: hasDatabase() ? false : skipMessage() }, () => {
  let server: TestServer;
  before(async () => {
    server = await startTestServer();
    server.app.set("trust proxy", 1);
  });
  after(async () => { if (server) await server.stop(); });

  function verify(email: string, code: string, { cookie = "", from }: { cookie?: string; from?: string } = {}) {
    return fetch(`${server.url}/api/auth/verify-email`, {
      method: "POST",
      headers: { "content-type": "application/json", cookie, ...(from && { "x-forwarded-for": from }) },
      body: JSON.stringify({ email, code }),
    });
  }

  const attemptsOn = async (userId: string) =>
    (await db().select().from(authTokens).where(eq(authTokens.userId, userId))).map((row) => row.attempts);

  test("a wrong code fails with the generic failure", async () => {
    const { user } = await register(server, "code_wrong");
    await waitForPendingCode(user.id);
    await replaceEmailVerifyCode({ userId: user.id, email: user.email!, ttlMs: 60_000 });

    const res = await verify(user.email!, "000000");
    const text = await res.text();
    assert.equal(res.status, 400, text);
    assert.equal(JSON.parse(text).code, "INVALID_TOKEN");
  });

  test("an unknown email fails with the same generic failure", async () => {
    const res = await verify("nobody-registered@example.test", "123456");
    const text = await res.text();
    assert.equal(res.status, 400, text);
    assert.equal(JSON.parse(text).code, "INVALID_TOKEN");
  });

  test("MAX_CODE_ATTEMPTS wrong guesses force a resend — the right code stops working before its TTL runs out", async () => {
    const { user, cookie } = await register(server, "code_capped");
    await waitForPendingCode(user.id);
    const code = await replaceEmailVerifyCode({ userId: user.id, email: user.email!, ttlMs: 60_000 });

    // Wrong guesses, each guaranteed not to collide with the real code.
    const wrong = code === "000000" ? "111111" : "000000";
    for (let i = 0; i < MAX_CODE_ATTEMPTS; i++) {
      const res = await verify(user.email!, wrong, { cookie });
      assert.equal(res.status, 400, `attempt ${i}: ${await res.text()}`);
    }
    const rows = await db().select().from(authTokens).where(eq(authTokens.userId, user.id));
    assert.equal(rows.length, 1, "a late background mint would leave a second, untouched row here");
    assert.ok(
      (rows[0]?.attempts ?? 0) >= MAX_CODE_ATTEMPTS,
      `the row's own attempts counter must reach the cap, got ${rows[0]?.attempts}`
    );

    for (const session of [{ cookie }, {}]) {
      const finalTry = await verify(user.email!, code, session);
      const finalText = await finalTry.text();
      assert.equal(finalTry.status, 400, finalText);
      assert.equal(JSON.parse(finalText).code, "INVALID_TOKEN");
    }
  });

  test("a resend does not hand back a fresh five guesses", async () => {
    const { user, cookie } = await register(server, "code_resend_cap");
    await waitForPendingCode(user.id);
    const first = await replaceEmailVerifyCode({ userId: user.id, email: user.email!, ttlMs: 60_000 });

    const wrong = first === "000000" ? "111111" : "000000";
    for (let i = 0; i < MAX_CODE_ATTEMPTS; i++) {
      assert.equal((await verify(user.email!, wrong, { cookie })).status, 400, `attempt ${i}`);
    }

    const second = await replaceEmailVerifyCode({ userId: user.id, email: user.email!, ttlMs: 60_000 });
    const res = await verify(user.email!, second, { cookie });
    const text = await res.text();
    assert.equal(res.status, 400, `the resent code redeemed past the cap: ${text}`);
    assert.equal(JSON.parse(text).code, "INVALID_TOKEN");
  });

  test("a code that outlived its TTL carries nothing onto its replacement", async () => {
    const { user } = await register(server, "code_resend_expired");
    await waitForPendingCode(user.id);
    await replaceEmailVerifyCode({ userId: user.id, email: user.email!, ttlMs: 60_000 });
    await db()
      .update(authTokens)
      .set({ attempts: MAX_CODE_ATTEMPTS, expiresAt: new Date(Date.now() - 1000) })
      .where(eq(authTokens.userId, user.id));

    const fresh = await replaceEmailVerifyCode({ userId: user.id, email: user.email!, ttlMs: 60_000 });
    const res = await verify(user.email!, fresh);
    assert.equal(res.status, 200, await res.text());
  });

  test("a code minted for one account does not redeem for a different account, even with the right digits", async () => {
    const { user: alice } = await register(server, "code_salt_alice");
    const { user: bob } = await register(server, "code_salt_bob");
    await waitForPendingCode(alice.id);
    const aliceCode = await replaceEmailVerifyCode({
      userId: alice.id,
      email: alice.email!,
      ttlMs: 60_000,
    });

    // If the hash were salted by code alone (no email), this would still
    // match alice's own row and return her userId — the email argument
    // naming bob wouldn't matter at all.
    const crossRedeem = await redeemAuthCode({ email: bob.email!, purpose: "email_verify", code: aliceCode });
    assert.equal(crossRedeem, null, "alice's code must not verify bob's account");

    const res = await verify(alice.email!, aliceCode);
    assert.equal(res.status, 200, await res.text());
  });

  test("fewer than MAX_CODE_ATTEMPTS wrong guesses still allow the right code through", async () => {
    const { user, cookie } = await register(server, "code_recovers");
    await waitForPendingCode(user.id);
    const code = await replaceEmailVerifyCode({ userId: user.id, email: user.email!, ttlMs: 60_000 });

    const wrong = code === "000000" ? "111111" : "000000";
    for (let i = 0; i < MAX_CODE_ATTEMPTS - 1; i++) {
      const res = await verify(user.email!, wrong, { cookie });
      assert.equal(res.status, 400, `attempt ${i}: ${await res.text()}`);
    }

    const res = await verify(user.email!, code, { cookie });
    assert.equal(res.status, 200, await res.text());
  });

  // The partial unique index only covers verified addresses, so several unverified accounts may
  // share one: holding the address must not let one of them spend, or redeem, another's code.
  test("a signed-in guess is judged against, and charged to, that account's code alone", async () => {
    const { user: alice, cookie } = await register(server, "code_shared_alice");
    const { user: bob } = await register(server, "code_shared_bob");
    await waitForPendingCode(alice.id);
    await waitForPendingCode(bob.id);
    const sharedEmail = "code_shared@example.test";
    await db().update(users).set({ email: sharedEmail }).where(inArray(users.id, [alice.id, bob.id]));
    await replaceEmailVerifyCode({ userId: alice.id, email: sharedEmail, ttlMs: 60_000 });
    const bobCode = await replaceEmailVerifyCode({ userId: bob.id, email: sharedEmail, ttlMs: 60_000 });

    const res = await verify(sharedEmail.toUpperCase(), bobCode, { cookie });
    assert.equal(res.status, 400, await res.text());
    assert.deepEqual([await attemptsOn(alice.id), await attemptsOn(bob.id)], [[1], [0]]);
  });

  test("a stranger's wrong guesses run out for the stranger, never for the code's owner", async () => {
    const { user, cookie } = await register(server, "code_owner");
    const { cookie: otherAccount } = await register(server, "code_stranger");
    await waitForPendingCode(user.id);
    const code = await replaceEmailVerifyCode({ userId: user.id, email: user.email!, ttlMs: 60_000 });
    const wrong = code === "000000" ? "111111" : "000000";

    const guess = (from: string, session = "") => verify(user.email!, wrong, { from, cookie: session });
    for (let i = 0; i < 5; i++) assert.equal((await guess("203.0.113.1", otherAccount)).status, 400, `guess ${i}`);
    const refused = await guess("203.0.113.1");
    assert.equal(refused.status, 429, "one address guessed past its budget");
    assert.equal(((await refused.json()) as { code: string }).code, "RATE_LIMITED");

    // The per-email ceiling is 10, whatever address each guess comes from.
    for (let i = 0; i < 5; i++) assert.equal((await guess(`203.0.113.${10 + i}`)).status, 400, `other address ${i}`);
    assert.equal((await guess("203.0.113.99")).status, 429, "guesses from many addresses had no ceiling");

    assert.deepEqual(await attemptsOn(user.id), [0], "a stranger's guess was charged to the owner's code");
    const res = await verify(user.email!, code, { cookie, from: "203.0.113.1" });
    assert.equal(res.status, 200, await res.text());
  });

  test("the code still redeems with no session, from an address nobody guessed from", async () => {
    const { user } = await register(server, "code_signed_out");
    await waitForPendingCode(user.id);
    const code = await replaceEmailVerifyCode({ userId: user.id, email: user.email!, ttlMs: 60_000 });
    const wrong = code === "000000" ? "111111" : "000000";
    for (let i = 0; i < 6; i++) await verify(user.email!, wrong, { from: "203.0.113.200" });
    const res = await verify(user.email!, code, { from: "203.0.113.201" });
    assert.equal(res.status, 200, await res.text());
  });
});
